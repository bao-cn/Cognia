package bao.gabriel.cognia.common.document;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class StructuralChunkerTest {
    @Test
    void neverPacksAcrossHeadingsAndKeepsParagraphs() {
        assertEquals(List.of("# A\none\n\ntwo", "# B\nthree", "第二章 结语\n四"),
                StructuralChunker.chunk("# A\none\n\ntwo\n# B\nthree\n第二章 结语\n四", "a.md", 1200, 120));
    }

    @Test
    void usesExactConfiguredWindowsForUnstructuredTextIncludingLargeOverlap() {
        assertEquals(List.of("012345", "234567", "456789", "6789a"),
                StructuralChunker.chunk("0123456789a", "a.txt", 6, 4));
        assertEquals(List.of("012345", "6789"), StructuralChunker.chunk("0123456789", null, 6, 0));
        assertTrue(StructuralChunker.chunk("  ", null, 1, 3).isEmpty());
    }

    @Test
    void fallsBackToWindowsForMalformedStructures() {
        assertEquals(List.of("a,\"012", "123456", "5678"),
                StructuralChunker.chunk("a,\"012345678", "a.csv", 6, 2));
        assertEquals(List.of("$$\nabc", "bcdefg", "fghi"),
                StructuralChunker.chunk("$$\nabcdefghi", "math.md", 6, 2));
    }

    @Test
    void oversizedSentenceStaysInOrderAndWindowsPreserveUnicode() {
        var chunks = StructuralChunker.chunk("前言。abcdefghijk。末尾", "a.txt", 6, 2);
        assertEquals(List.of("前言。", "abcdef", "efghij", "ijk。", "末尾"), chunks);
        for (String part : StructuralChunker.chunk("a😃b😃c😃d", null, 4, 2)) {
            assertFalse(Character.isLowSurrogate(part.charAt(0)));
            assertFalse(Character.isHighSurrogate(part.charAt(part.length() - 1)));
        }
    }

    @Test
    void protectsEquationsAndFencesDespiteInternalPunctuation() {
        for (String block : List.of("$$\na=|b|\n\n+c\n$$", "$$a+b。c=d;f=g$$", "\\[abc;def。ghi\\]", "$abc;def。ghi$",
                "\\begin{align}a&=b\\\\\nc&=d\\end{align}", "~~~py\n# a\n\nprint(1)\n~~~")) {
            var chunks = StructuralChunker.chunk("引言\n\n" + block + "\n\n小结", "a.md", 10, 3);
            assertEquals(List.of("引言", block, "小结"), chunks);
        }
    }

    @Test
    void splitsTablesOnlyBetweenRowsAndRepeatsHeader() {
        String header = "|a|b|\n|---|---|";
        assertEquals(List.of(header + "\n|1|2|", header + "\n|3|4|"),
                StructuralChunker.chunk(header + "\n|1|2|\n|3|4|", "t.md", 22, 8));
        assertEquals(List.of("a\tb\n1\t2", "a\tb\n3\t4"),
                StructuralChunker.chunk("a\tb\n1\t2\n3\t4", "t.docx", 8, 2));
        assertEquals(List.of("a,b\n1,\"2\n3\"", "a,b\n4,5"),
                StructuralChunker.chunk("a,b\n1,\"2\n3\"\n4,5", "t.CSV", 12, 1));
    }
}
