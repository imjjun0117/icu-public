package com.monitoring.wire;

import io.protostuff.ByteArrayInput;
import io.protostuff.LinkedBuffer;
import io.protostuff.ProtobufOutput;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.DataFormatException;
import java.util.zip.Deflater;
import java.util.zip.Inflater;

// contracts/collector.proto. Both endpoints use the same Java 7-compatible Protobuf codec.
public final class CollectorWire {
    public static final int MAX_FRAME = 1024 * 1024;
    public static final int MAX_BATCH = 50;
    private static final int MAX_LOG = 128 * 1024 * 3; // decoded legacy file may expand in UTF-8
    private static final int COMPRESS_AT = 16 * 1024;
    private static final int VERSION = 2;

    private CollectorWire() {}

    private static ProtobufOutput output() {
        return new ProtobufOutput(LinkedBuffer.allocate(256));
    }

    public static byte[] xlog(long start, long duration, String method, String path, String ip, int status) {
        ProtobufOutput out = output();
        try {
            out.writeUInt64(1, start, false);
            out.writeUInt64(2, duration, false);
            out.writeString(3, method, false);
            out.writeString(4, path, false);
            if (ip != null && !ip.isEmpty()) out.writeString(5, ip, false);
            out.writeUInt32(6, status, false);
            return out.toByteArray();
        } catch (IOException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public static byte[] batch(List<byte[]> items, long dropped) {
        require(items.size() <= MAX_BATCH && dropped >= 0);
        ProtobufOutput out = output();
        try {
            out.writeUInt32(1, VERSION, false);
            for (byte[] item : items) out.writeByteArray(3, item, true);
            out.writeUInt64(4, dropped, false);
            return frame(out);
        } catch (IOException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public static byte[] encode(Map<String, ?> message) {
        try {
            ProtobufOutput out = output();
            out.writeUInt32(1, VERSION, false);
            out.writeByteArray(2, value(null, message, 0), false);
            return frame(out);
        } catch (IOException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static byte[] frame(ProtobufOutput out) {
        require(out.getSize() <= MAX_FRAME);
        return out.toByteArray();
    }

    private static byte[] value(String key, Object v, int depth) throws IOException {
        require(depth <= 24);
        ProtobufOutput out = output();
        if (key != null) out.writeString(1, key, false);
        if (v == null) {
            out.writeBool(7, true, false);
        } else if (v instanceof Map) {
            out.writeBool(6, false, false);
            for (Map.Entry<?, ?> field : ((Map<?, ?>) v).entrySet()) {
                out.writeByteArray(9, value((String) field.getKey(), field.getValue(), depth + 1), true);
            }
        } else if (v instanceof List) {
            out.writeBool(6, true, false);
            for (Object item : (List<?>) v) out.writeByteArray(9, value(null, item, depth + 1), true);
        } else if (v instanceof Boolean) {
            out.writeBool(4, (Boolean) v, false);
        } else if (v instanceof Double || v instanceof Float) {
            out.writeDouble(3, ((Number) v).doubleValue(), false);
        } else if (v instanceof Number) {
            out.writeInt64(2, ((Number) v).longValue(), false);
        } else {
            String text = (String) v;
            if ("text".equals(key) && text.length() >= COMPRESS_AT / 3) {
                byte[] raw = text.getBytes(StandardCharsets.UTF_8);
                require(raw.length <= MAX_LOG);
                if (raw.length >= COMPRESS_AT && compress(out, raw)) return out.toByteArray();
            }
            out.writeString(5, text, false);
        }
        return frame(out);
    }

    private static boolean compress(ProtobufOutput out, byte[] raw) throws IOException {
        Deflater compressor = new Deflater(Deflater.BEST_SPEED);
        try {
            compressor.setInput(raw);
            compressor.finish();
            byte[] buffer = new byte[raw.length];
            int size = compressor.deflate(buffer);
            if (!compressor.finished() || size >= raw.length) return false;
            out.writeByteRange(false, 8, buffer, 0, size, false);
            return true;
        } finally {
            compressor.end();
        }
    }

    public static Map<String, Object> decode(byte[] data) {
        require(data.length <= MAX_FRAME);
        try {
            ByteArrayInput in = input(data);
            require(in.readTag() == 8 && in.readUInt32() == VERSION);
            int tag = in.readTag();
            if (tag == 18) {
                ByteArrayInput root = input(bounded(in).readByteArray());
                require(root.readTag() == 48 && !root.readBool());
                Map<String, Object> body = fields(root, 0, new Budget());
                require(in.readTag() == 0 && !"xlog".equals(body.get("type")));
                return body;
            }
            List<Map<String, Object>> items = new ArrayList<Map<String, Object>>();
            while (tag == 26) {
                require(items.size() < MAX_BATCH);
                items.add(readXlog(bounded(in).readByteArray()));
                tag = in.readTag();
            }
            require(tag == 32);
            long dropped = in.readUInt64();
            require(dropped >= 0 && in.readTag() == 0);
            Map<String, Object> result = new LinkedHashMap<String, Object>();
            result.put("type", "xlog");
            result.put("items", items);
            result.put("dropped", dropped);
            return result;
        } catch (IOException | IndexOutOfBoundsException invalid) {
            throw new IllegalArgumentException("INVALID_PROTOBUF", invalid);
        }
    }

    public static Map<String, Object> readXlog(byte[] bytes) throws IOException {
        ByteArrayInput in = input(bytes);
        Map<String, Object> item = new LinkedHashMap<String, Object>();
        require(in.readTag() == 8);
        item.put("started_at", in.readUInt64());
        require(in.readTag() == 16);
        item.put("duration_ms", in.readUInt64());
        require(in.readTag() == 26);
        item.put("method", bounded(in).readString());
        require(in.readTag() == 34);
        item.put("path", bounded(in).readString());
        int tag = in.readTag();
        if (tag == 42) {
            item.put("client_ip", bounded(in).readString());
            tag = in.readTag();
        }
        require(tag == 48);
        item.put("status", in.readUInt32());
        require(in.readTag() == 0);
        return item;
    }

    // Check the length before allocation without adding an untrusted length to the offset.
    private static ByteArrayInput bounded(ByteArrayInput in) throws IOException {
        int start = in.currentOffset();
        int length = in.readRawVarint32();
        require(length >= 0 && length <= in.currentLimit() - in.currentOffset());
        return in.reset(start, in.currentLimit() - start);
    }

    private static ByteArrayInput input(byte[] data) {
        return new ByteArrayInput(data, false);
    }

    private static final class Budget {
        int remaining = 20000;
        boolean compressed;
    }

    private static Map<String, Object> fields(ByteArrayInput in, int depth, Budget budget) throws IOException {
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        for (int tag; (tag = in.readTag()) != 0; ) {
            require(tag == 74);
            ByteArrayInput child = input(bounded(in).readByteArray());
            require(child.readTag() == 10);
            String key = bounded(child).readString();
            require(!result.containsKey(key));
            result.put(key, readValue(child, key, depth + 1, budget));
        }
        return result;
    }

    private static Object readValue(ByteArrayInput in, String key, int depth, Budget budget) throws IOException {
        require(depth <= 24 && --budget.remaining >= 0);
        Object result;
        switch (in.readTag()) {
            case 16: result = in.readInt64(); break;
            case 25: result = in.readDouble(); break;
            case 32: result = in.readBool(); break;
            case 42: result = bounded(in).readString(); break;
            case 56: require(in.readBool()); result = null; break;
            case 66:
                require("text".equals(key) && !budget.compressed);
                budget.compressed = true;
                result = inflate(bounded(in).readByteArray());
                break;
            case 48:
                if (!in.readBool()) return fields(in, depth, budget);
                List<Object> list = new ArrayList<Object>();
                for (int tag; (tag = in.readTag()) != 0; ) {
                    require(tag == 74);
                    list.add(readValue(input(bounded(in).readByteArray()), null, depth + 1, budget));
                }
                return list;
            default: throw new IllegalArgumentException("INVALID_VALUE");
        }
        require(in.readTag() == 0);
        return result;
    }

    private static String inflate(byte[] data) {
        Inflater inflater = new Inflater();
        try {
            inflater.setInput(data);
            byte[] raw = new byte[MAX_LOG + 1];
            int size = inflater.inflate(raw);
            require(size <= MAX_LOG && inflater.finished() && inflater.getRemaining() == 0);
            return new String(raw, 0, size, StandardCharsets.UTF_8);
        } catch (DataFormatException invalid) {
            throw new IllegalArgumentException("INVALID_LOG", invalid);
        } finally {
            inflater.end();
        }
    }

    private static void require(boolean valid) {
        if (!valid) throw new IllegalArgumentException("INVALID_FRAME");
    }
}
