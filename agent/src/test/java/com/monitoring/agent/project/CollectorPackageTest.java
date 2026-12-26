package com.monitoring.agent.project;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;

class CollectorPackageTest {
    @Test void packageMatchesSavedRuntime(@TempDir Path dir) throws Exception {
        var db=mock(JdbcTemplate.class);
        var controller=new CollectorPackageController(db,dir.toString());
        for(String runtime:List.of("LEGACY","BOOT2","BOOT3")){
            when(db.queryForList(anyString(),eq(String.class),eq("market"),eq("dev"))).thenReturn(List.of(runtime));
            String jar="collector-"+(runtime.equals("BOOT3")?"jakarta":"javax")+"-2.0.0.jar";
            Files.writeString(dir.resolve(jar),"test");
            for(boolean update:List.of(false,true)) {
                var entries=new HashMap<String,String>();
                try(var zip=new ZipInputStream(new ByteArrayInputStream(controller.download("market","dev",update).getBody()))){
                    for(var entry=zip.getNextEntry();entry!=null;entry=zip.getNextEntry())
                        entries.put(entry.getName(),new String(zip.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8));
                }
                assertEquals("test",entries.get(jar));
                if (update) assertEquals(java.util.Set.of(jar,"CHANGELOG.txt"), entries.keySet());
                else if (runtime.equals("LEGACY")) {
                    assertTrue(entries.get("monitor.properties").contains("monitor.token=\n"));
                    assertTrue(entries.get("web-fragment.xml").contains("/monitor/v1/*"));
                } else assertTrue(entries.get("application.yml").contains("ICU_COLLECTOR_TOKEN"));
            }
        }
    }
}
