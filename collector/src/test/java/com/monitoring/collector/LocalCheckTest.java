package com.monitoring.collector;

import static org.junit.Assert.*;
import com.google.gson.JsonObject;
import java.io.File;
import java.util.Collections;
import java.util.Map;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class LocalCheckTest {
    @Rule public TemporaryFolder files = new TemporaryFolder();

    @Test public void localPolicyAndFreshness() throws Exception {
        CollectorConfiguration config = new CollectorConfiguration(null, null);
        File log = files.newFile("app.log");
        JsonObject spec = new JsonObject();
        spec.addProperty("local_type","FILE");
        spec.addProperty("target",log.getPath());
        spec.addProperty("seconds",3);
        spec.addProperty("minutes",1);
        assertTrue(LocalCheck.run(spec,config) instanceof Map);
        config.override(Collections.singletonMap("monitor.file.allowed-roots",files.getRoot().getPath()));
        assertEquals("UP",((CheckResult)LocalCheck.run(spec,config)).getStatus());
        assertTrue(log.setLastModified(System.currentTimeMillis()-120000));
        assertEquals("FILE_STALE",((CheckResult)LocalCheck.run(spec,config)).getResultCode());
        spec.addProperty("target",new File(files.getRoot(),"../outside").getPath());
        assertTrue(LocalCheck.run(spec,config) instanceof Map);
        spec.addProperty("target","localhost:8080");
        spec.addProperty("local_type","TCP");
        assertTrue(LocalCheck.run(spec,config) instanceof Map);
    }
}
