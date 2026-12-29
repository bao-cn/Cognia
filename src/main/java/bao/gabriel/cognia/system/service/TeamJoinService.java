package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.Team;
import bao.gabriel.cognia.system.entity.TeamMember;
import bao.gabriel.cognia.system.entity.User;
import bao.gabriel.cognia.system.mapper.TeamMapper;
import bao.gabriel.cognia.system.mapper.TeamMemberMapper;
import bao.gabriel.cognia.system.mapper.UserMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Service
@Slf4j
@RequiredArgsConstructor
public class TeamJoinService {
    private final JdbcTemplate db;
    private final TeamMapper teams;
    private final UserMapper users;
    private final TeamMemberMapper members;
    private final SiteSettingService settings;
    private final NotificationService inbox;
    private final ApplicationEventPublisher events;
    private final EmailService mail;

    public record Request(String id, String userId, String username, String nickname, String reason, String createdAt) {}
    record Mail(String address, String team, String title, String text) {}

    // Only the owner sees other people's submissions. Applicants can see their own pending request.
    public List<Request> pending(long teamId, long actor) {
        return db.query("""
                SELECT r.id,u.id,u.username,u.nickname,r.reason,r.create_time
                FROM sys_team_join_request r JOIN sys_team t ON t.id=r.team_id
                JOIN sys_user u ON u.id=r.applicant_id
                WHERE NOT t.is_deleted AND NOT u.is_deleted AND t.id=? AND r.status='PENDING'
                AND (t.owner_id=? OR r.applicant_id=?) ORDER BY r.id
                """, (r,i) -> new Request(r.getString(1),r.getString(2),r.getString(3),r.getString(4),
                r.getString(5),settings.formatDateTime(r.getTimestamp(6).toLocalDateTime())), teamId,actor,actor);
    }

    private Team lockTeam(long id) {
        if (db.queryForList("SELECT id FROM sys_team WHERE id=? AND NOT is_deleted FOR UPDATE",Long.class,id).isEmpty())
            throw BusinessException.notFound("团队不存在");
        return teams.selectById(id);
    }

    public Team checkInvitation(long team, long user, long actor) {
        Team locked = lockTeam(team);
        if (locked.getOwnerId() != actor) throw BusinessException.forbidden("仅团队所有者可邀请成员");
        if (exists("SELECT 1 FROM sys_team_join_request WHERE team_id=? AND applicant_id=? AND status='PENDING'",team,user))
            throw BusinessException.conflict("此用户已提交加入申请，请在成员管理中审核");
        return locked;
    }

    private boolean exists(String sql, long team, long user) {
        return !db.queryForList(sql, Integer.class,team,user).isEmpty();
    }

    // Serialize admission across different teams to enforce the per-person limit, including invitations.
    private User eligible(long team, long user) {
        if (db.queryForList("SELECT id FROM sys_user WHERE id=? AND status=1 AND NOT is_deleted FOR UPDATE", Long.class,user).isEmpty())
            throw BusinessException.badRequest("申请人账号不可用");
        if (exists("SELECT 1 FROM sys_team_member WHERE team_id=? AND user_id=?",team,user))
            throw BusinessException.conflict("已是团队成员");
        int limit = settings.getSetting().teamJoinLimit();
        if (db.queryForObject("SELECT count(*) FROM sys_team_member WHERE user_id=? AND role<>'OWNER'",Integer.class,user) >= limit)
            throw BusinessException.badRequest("最多只能加入 " + limit + " 个团队");
        return users.selectById(user);
    }

    public void admit(Team team, long user) {
        eligible(team.getId(),user);
        TeamMember member = new TeamMember();
        member.setTeamId(team.getId());
        member.setUserId(user);
        String role = team.getDefaultMemberRole();
        member.setRole(TeamMember.ROLE_MANAGER.equals(role) || TeamMember.ROLE_EDITOR.equals(role) ? role : TeamMember.ROLE_MEMBER);
        member.setJoinedAt(LocalDateTime.now());
        members.insert(member);
    }

    @Transactional
    public void apply(long teamId, long user, String reason) {
        Team team = lockTeam(teamId);
        if (!Boolean.TRUE.equals(team.getJoinRequestsEnabled())) throw BusinessException.forbidden("团队未开放加入申请");
        User applicant = eligible(teamId,user);
        if (exists("SELECT 1 FROM sys_team_invitation WHERE team_id=? AND invitee_id=? AND status='PENDING'",teamId,user))
            throw BusinessException.conflict("已有邀请，请前往「我的团队」处理");
        String note = reason == null ? "" : reason.strip();
        Long id = db.query("""
                INSERT INTO sys_team_join_request(team_id,applicant_id,reason) VALUES (?,?,?)
                ON CONFLICT DO NOTHING RETURNING id
                """, rs -> rs.next() ? rs.getLong(1) : null, teamId,user,note);
        if (id == null) throw BusinessException.conflict("已提交申请，请等待审核");
        String name = StringUtils.hasText(applicant.getNickname()) ? applicant.getNickname() : applicant.getUsername();
        notify(team,team.getOwnerId(),id,"PENDING","新的团队加入申请",
                name + "（@" + applicant.getUsername() + "）申请加入「" + team.getName() + "」。" +
                (note.isEmpty() ? "" : "申请理由为“" + note + "”。") + "请前往团队设置的成员管理中审核。");
    }

    @Transactional
    public void withdraw(long teamId, long id, long actor) {
        lockTeam(teamId);
        if (db.update("""
                UPDATE sys_team_join_request SET status='WITHDRAWN',resolved_at=now()
                WHERE team_id=? AND id=? AND applicant_id=? AND status='PENDING'
                """,teamId,id,actor) != 1) throw BusinessException.conflict("申请不存在或已处理");
    }

    @Transactional
    public void review(long teamId, long id, long actor, boolean approve) {
        Team team = lockTeam(teamId);
        if (team.getOwnerId() != actor) throw BusinessException.forbidden("仅团队所有者可审核申请");
        String status = approve ? "APPROVED" : "REJECTED";
        Long applicant = db.query("""
                UPDATE sys_team_join_request SET status=?,reviewer_id=?,resolved_at=now()
                WHERE team_id=? AND id=? AND status='PENDING' RETURNING applicant_id
                """, rs -> rs.next() ? rs.getLong(1) : null, status,actor,teamId,id);
        if (applicant == null) throw BusinessException.conflict("申请已处理或已撤回");
        if (approve) admit(team,applicant);
        notify(team,applicant,id,status,approve ? "团队加入申请已通过" : "团队加入申请未通过",
                "你加入「" + team.getName() + "」的申请" + (approve ? "已通过，现在可以访问团队空间。" : "未通过。"));
    }

    private void notify(Team team, long recipient, long id, String status, String title, String text) {
        inbox.notify(recipient,"TEAM_JOIN_REQUEST",title,text,Map.of("teamSlug",team.getSlug(),
                "requestId",String.valueOf(id),"status",status));
        User user = users.selectById(recipient);
        if (user != null && user.isEnabled() && StringUtils.hasText(user.getEmail()))
            events.publishEvent(new Mail(user.getEmail(),team.getName(),title,text));
    }

    @TransactionalEventListener
    public void sendAfterCommit(Mail event) {
        Thread.startVirtualThread(() -> {
            try { mail.sendTeamNotification(event.address(),event.team(),event.title(),event.text()); }
            catch (RuntimeException ex) { log.warn("Team notification email failed ({})",ex.getClass().getSimpleName()); }
        });
    }
}
