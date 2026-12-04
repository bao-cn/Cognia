package bao.gabriel.cognia.bot.service;

import bao.gabriel.cognia.bot.dto.BotResponse;
import bao.gabriel.cognia.bot.dto.BotUserBindingResponse;
import bao.gabriel.cognia.bot.dto.CreateBotBindingRequest;
import bao.gabriel.cognia.bot.dto.SaveBotRequest;
import bao.gabriel.cognia.bot.entity.Bot;

import java.util.List;

public interface BotService {

    List<BotResponse> list(Long ownerId);

    BotResponse get(Long id, Long ownerId);

    BotResponse create(Long ownerId, SaveBotRequest request);

    BotResponse update(Long id, Long ownerId, SaveBotRequest request);

    BotResponse setEnabled(Long id, Long ownerId, boolean enabled);

    void delete(Long id, Long ownerId);

    List<BotUserBindingResponse> listBindings(Long id, Long ownerId);

    BotUserBindingResponse addBinding(Long id, Long ownerId, CreateBotBindingRequest request);

    void removeBinding(Long id, Long bindingId, Long ownerId);

    Bot findOwned(Long id, Long ownerId);
}
