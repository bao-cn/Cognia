package bao.gabriel.cognia.common.document;

import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Pack complete sections and paragraphs. Only unstructured runs use sliding windows. */
@Slf4j
public final class StructuralChunker {
    // EmbeddingServiceImpl trims inputs at this length.
    private static final int INPUT_LIMIT = 8000;
    private static final Pattern HEADING = Pattern.compile(
            "^(?:#{1,6}\\s+|第[一二三四五六七八九十百零〇两0-9]+[章节篇部]|[一二三四五六七八九十]+、|\\d+(?:\\.\\d+)+\\s+).*");
    private static final Pattern FORMULA = Pattern.compile(
            "(?s)\\$\\$.*?\\$\\$|\\\\\\[.*?\\\\]|\\\\\\(.*?\\\\\\)|"
                    + "\\\\begin\\{(equation\\*?|align\\*?|gather\\*?|multline\\*?|displaymath|matrix|cases)\\}.*?\\\\end\\{\\1\\}"
                    + "|(?<!\\\\)\\$[^$\\n]+?\\$");
    private static final Pattern ENVIRONMENT = Pattern.compile("^\\\\begin\\{([a-zA-Z]+\\*?)\\}");
    private static final Pattern SENTENCE = Pattern.compile("(?<=[。！？!?；;])|(?<=\\.)\\s+|\\n");
    private static final Pattern SEPARATOR = Pattern.compile("[| :\\t-]*-{2,}[| :\\t-]*");

    private final int size;
    private final int overlap;
    private final List<String> chunks = new ArrayList<>();
    private final StringBuilder current = new StringBuilder();

    private StructuralChunker(int size, int overlap) {
        this.size = Math.clamp(size, 1, INPUT_LIMIT);
        this.overlap = overlap >= 0 && overlap < this.size ? overlap : 0;
    }

    public static List<String> chunk(String text, String fileName, int maxChars, int overlapChars) {
        if (text == null || text.isBlank()) return List.of();
        String normalized = text.replace("\r\n", "\n").replace('\r', '\n').strip();
        StructuralChunker parser = new StructuralChunker(maxChars, overlapChars);
        try {
            if (fileName != null && fileName.toLowerCase(Locale.ROOT).endsWith(".csv")) {
                parser.table(csvRows(normalized));
            } else {
                parser.parse(normalized.split("\n", -1));
            }
            parser.flush();
            if (!parser.chunks.isEmpty()) return parser.chunks;
        } catch (RuntimeException ex) {
            log.warn("Structural chunking failed ({}), using sliding windows", ex.getClass().getSimpleName());
        }
        parser.chunks.clear();
        parser.windows(normalized);
        return parser.chunks;
    }

    private void parse(String[] lines) {
        StringBuilder paragraph = new StringBuilder();
        for (int i = 0; i < lines.length;) {
            String line = lines[i].strip();
            boolean heading = HEADING.matcher(line).matches();
            boolean fence = line.startsWith("~~~") || line.startsWith("```");
            String endMath = mathDelimiter(line);
            boolean row = isRow(lines[i]);
            if (heading || fence || row || endMath != null || line.isEmpty()) {
                prose(paragraph.toString().strip());
                paragraph.setLength(0);
            }
            if (fence || endMath != null) {
                String delimiter = fence ? line.substring(0, 3) : endMath;
                StringBuilder block = new StringBuilder(lines[i++]);
                boolean closed = false;
                while (i < lines.length) {
                    String next = lines[i++];
                    block.append('\n').append(next);
                    if (fence ? next.stripLeading().startsWith(delimiter) : next.contains(delimiter)) {
                        closed = true;
                        break;
                    }
                }
                if (!closed) {
                    flush();
                    windows(block.toString());
                } else {
                    atomic(block.toString());
                }
            } else if (row) {
                List<String> rows = new ArrayList<>();
                while (i < lines.length && isRow(lines[i])) rows.add(lines[i++]);
                table(rows);
            } else {
                if (heading) flush();
                if (!line.isEmpty()) paragraph.append(lines[i]).append('\n');
                i++;
            }
        }
        prose(paragraph.toString().strip());
    }

    private static String mathDelimiter(String line) {
        if (line.startsWith("$$") && line.indexOf("$$", 2) < 0) return "$$";
        if (line.startsWith("\\[") && !line.contains("\\]")) return "\\]";
        Matcher env = ENVIRONMENT.matcher(line);
        if (!env.find()) return null;
        String end = "\\end{" + env.group(1) + "}";
        return line.contains(end) ? null : end;
    }

    private static boolean isRow(String line) {
        return line.contains("\t") || (line.contains("|") && !line.startsWith("$$") && !line.startsWith("\\["));
    }

    // A quoted CSV field may contain newlines and escaped double quotes.
    private static List<String> csvRows(String text) {
        List<String> rows = new ArrayList<>();
        boolean quoted = false;
        int start = 0;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '"') quoted = !quoted;
            if (!quoted && c == '\n') {
                rows.add(text.substring(start, i));
                start = i + 1;
            }
        }
        if (quoted) throw new IllegalArgumentException("Unterminated CSV field");
        rows.add(text.substring(start));
        return rows;
    }

    private void table(List<String> rows) {
        String header = rows.getFirst();
        int first = 1;
        if (rows.size() > 1 && SEPARATOR.matcher(rows.get(1)).matches()) {
            header += "\n" + rows.get(1);
            first++;
        }
        StringBuilder part = new StringBuilder(header);
        for (int i = first; i < rows.size(); i++) {
            String row = rows.get(i);
            if (part.length() + 1 + row.length() > size && !part.isEmpty()) {
                atomic(part.toString());
                part.setLength(0);
                if (header.length() + 1 + row.length() <= size) part.append(header);
            }
            if (!part.isEmpty()) part.append('\n');
            part.append(row);
        }
        atomic(part.toString());
    }

    private void prose(String paragraph) {
        if (paragraph.isBlank()) return;
        if (paragraph.length() <= size) {
            append(paragraph, "\n\n");
            return;
        }
        flush();
        Matcher math = FORMULA.matcher(paragraph);
        int start = 0;
        while (math.find()) {
            sentences(paragraph.substring(start, math.start()));
            atomic(math.group());
            start = math.end();
        }
        sentences(paragraph.substring(start));
    }

    private void sentences(String text) {
        int start = 0;
        Matcher matcher = SENTENCE.matcher(text);
        while (matcher.find()) {
            append(text.substring(start, matcher.end()), "");
            start = matcher.end();
        }
        append(text.substring(start), "");
    }

    private void append(String value, String separator) {
        if (value.isBlank()) return;
        if (current.length() + separator.length() + value.length() > size) flush();
        if (value.length() > size) {
            windows(value);
            return;
        }
        if (!current.isEmpty()) current.append(separator);
        current.append(value);
    }

    private void atomic(String block) {
        if (block.length() <= size) {
            append(block, "\n");
        } else if (block.length() <= INPUT_LIMIT) {
            flush();
            chunks.add(block);
        } else {
            log.warn("Protected block exceeds embedding input limit, using sliding windows");
            flush();
            windows(block);
        }
    }

    private void flush() {
        if (!current.isEmpty()) chunks.add(current.toString().strip());
        current.setLength(0);
    }

    private void windows(String text) {
        for (int start = 0; start < text.length();) {
            int end = Math.min(start + size, text.length());
            if (end < text.length() && Character.isLowSurrogate(text.charAt(end))) {
                end += end == start + 1 ? 1 : -1;
            }
            String part = text.substring(start, end);
            if (!part.isBlank()) chunks.add(part);
            if (end == text.length()) break;
            start = Math.max(start + 1, end - overlap);
            if (Character.isLowSurrogate(text.charAt(start))) start++;
        }
    }
}
