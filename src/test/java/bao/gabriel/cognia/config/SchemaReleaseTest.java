package bao.gabriel.cognia.config;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Properties;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

class SchemaReleaseTest {
    private final Properties config = properties();

    private static Properties properties() {
        var yaml = new YamlPropertiesFactoryBean();
        yaml.setResources(new ClassPathResource("application.yaml"));
        return yaml.getObject();
    }

    @Test
    void releasesHaveMajorMinorAndZeroPatch() throws Exception {
        String location = config.getProperty("spring.flyway.locations");
        var files = new PathMatchingResourcePatternResolver().getResources(location + "/V*.sql");
        assertTrue(files.length > 0);
        for (var file : files) {
            String name = file.getFilename();
            assertTrue(name.matches("V(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.]0__[a-z0-9_]+[.]sql"), name);
        }
        assertTrue(new ClassPathResource("db/releases/R__development.sql").exists());
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "COGNIA_INGESTION_TEST_JDBC", matches = "jdbc:postgresql:.*")
    void freshInstallAndLegacyUpgradeKeepDataAndAcceptNextRelease(@TempDir Path pending) throws Exception {
        var source = new DriverManagerDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"));
        var db = new JdbcTemplate(source);
        var schema = "migration_test_" + UUID.randomUUID().toString().replace("-", "");
        db.execute("CREATE SCHEMA " + schema);
        try {
            String location = config.getProperty("spring.flyway.locations");
            for (var resource : new PathMatchingResourcePatternResolver().getResources(location + "/*.sql")) {
                Files.write(pending.resolve(resource.getFilename()), resource.getContentAsByteArray());
            }
            var settings = Flyway.configure().dataSource(source).defaultSchema(schema).schemas(schema)
                    .baselineOnMigrate(Boolean.parseBoolean(config.getProperty("spring.flyway.baseline-on-migrate")))
                    .baselineVersion(config.getProperty("spring.flyway.baseline-version"))
                    .locations("filesystem:" + pending);
            var fresh = settings.table("fresh_history").load();
            fresh.migrate();
            fresh.validate();
            assertEquals(0, fresh.migrate().migrationsExecuted);
            assertNotNull(db.queryForObject("SELECT to_regclass('" + schema + ".idx_visual_512')", String.class));
            db.update("UPDATE " + schema + ".sys_site_setting SET password_reset_enabled=false WHERE id=1");

            // Simulate the old developer database without touching its historical rows.
            var flyway = settings.table(config.getProperty("spring.flyway.table")).load();
            db.execute("CREATE TABLE " + schema + ".flyway_schema_history AS "
                    + "SELECT i::text AS version, i<>5 AS success FROM generate_series(1,5) i");
            assertThrows(FlywayException.class, flyway::migrate);
            db.update("UPDATE " + schema + ".flyway_schema_history SET success=true");
            db.execute("ALTER TABLE " + schema + ".sys_metric_event DROP COLUMN trace_id");
            flyway.migrate();
            flyway.validate();
            assertFalse(db.queryForObject("SELECT password_reset_enabled FROM " + schema
                    + ".sys_site_setting WHERE id=1", Boolean.class));
            assertEquals(5, db.queryForObject("SELECT count(*) FROM " + schema + ".flyway_schema_history", Integer.class));
            db.execute("SELECT trace_id, error_code FROM " + schema + ".sys_metric_event LIMIT 0");

            Path development = pending.resolve("R__development.sql");
            Files.writeString(development, "\nSELECT 1;\n", StandardOpenOption.APPEND);
            assertEquals(1, flyway.migrate().migrationsExecuted);
            assertEquals(0, flyway.migrate().migrationsExecuted);
            String[] parts = flyway.info().current().getVersion().toString().split("[.]");
            String next = "V" + parts[0] + "." + (Integer.parseInt(parts[1]) + 1) + ".0__next.sql";
            Files.copy(development, pending.resolve(next));
            Files.writeString(development, "-- Pending changes\n");
            assertEquals(2, flyway.migrate().migrationsExecuted);
            assertEquals(0, flyway.migrate().migrationsExecuted);
        } finally {
            db.execute("DROP SCHEMA " + schema + " CASCADE");
        }
    }
}
