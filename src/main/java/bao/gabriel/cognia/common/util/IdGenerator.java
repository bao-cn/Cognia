package bao.gabriel.cognia.common.util;

import java.security.SecureRandom;

/**
 * Generates lexicographically sortable 26-character ULID identifiers.
 * The first 10 characters encode milliseconds since the Unix epoch, so IDs
 * created later sort after earlier ones within the same process and across
 * nodes with reasonably synchronized clocks.
 */
public final class IdGenerator {

    private static final char[] CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ".toCharArray();
    private static final SecureRandom RANDOM = new SecureRandom();

    private IdGenerator() {
    }

    public static String next() {
        byte[] bytes = new byte[16];
        long timestamp = System.currentTimeMillis();
        for (int i = 5; i >= 0; i--) {
            bytes[i] = (byte) (timestamp & 0xFF);
            timestamp >>>= 8;
        }
        byte[] random = new byte[10];
        RANDOM.nextBytes(random);
        System.arraycopy(random, 0, bytes, 6, random.length);

        StringBuilder result = new StringBuilder(26);
        int buffer = 0;
        int bits = 0;
        for (byte value : bytes) {
            buffer = (buffer << 8) | (value & 0xFF);
            bits += 8;
            while (bits >= 5) {
                result.append(CROCKFORD[(buffer >>> (bits - 5)) & 31]);
                bits -= 5;
            }
        }
        if (bits > 0) {
            result.append(CROCKFORD[(buffer << (5 - bits)) & 31]);
        }
        return result.toString();
    }
}
