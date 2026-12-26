package com.monitoring.collector;

import com.monitoring.wire.CollectorWire;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.Test;
import static org.junit.Assert.*;

public class CollectorWireTest {
    @Test
    public void preservesNullsLongsUnicodeAndNestedValues() throws Exception {
        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("value", Arrays.asList(null, 0.125, Long.MAX_VALUE, -5L, true, "한글 🔎"));
        data.put("empty", Collections.emptyList());
        data.put("object", Collections.emptyMap());
        assertEquals(data, CollectorWire.decode(CollectorWire.encode(data)));
        byte[] item = CollectorWire.xlog(1700000000000L, 42, "GET", "/한글/🔎", null, 404);
        assertEquals("/한글/🔎", CollectorWire.readXlog(item).get("path"));
        assertFalse(CollectorWire.readXlog(item).containsKey("client_ip"));
    }

    @Test
    public void compressesOnlyLargeLogTextAndRejectsTruncation() {
        char[] chars = new char[16384];
        Arrays.fill(chars, 'a');
        String text = new String(chars);
        Map<String, String> body = Collections.singletonMap("text", text);
        byte[] small = CollectorWire.encode(Collections.singletonMap("text", text.substring(1)));
        byte[] large = CollectorWire.encode(body);
        assertTrue(small.length >= 16383);
        assertTrue(large.length < 1024);
        assertEquals(body, CollectorWire.decode(large));
        large[large.length - 1] ^= 1;
        reject(large);
        reject(Arrays.copyOf(small, small.length - 1));
        reject(new byte[] {8, 1, 32, 0});
        reject(new byte[] {8, 2, 18, -1, -1, -1, -1, 7});
        reject(new byte[] {8, 2, 18, -128});
        reject(new byte[CollectorWire.MAX_FRAME + 1]);
    }

    private static void reject(byte[] data) {
        try {
            CollectorWire.decode(data);
            fail("Malformed frame accepted");
        } catch (IllegalArgumentException expected) {
            // Invalid frames must never reach storage.
        }
    }
}
