package bao.gabriel.cognia.common.document;

import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.w3c.dom.Node;

/** POI's paragraph text omits native Office Math. Keep common operators explicit
 * and preserve readable operands from unsupported constructs in document order. */
final class WordMath {
    private WordMath() {}

    static String text(XWPFParagraph paragraph) {
        Node root = paragraph.getCTP().getDomNode();
        for (Node node = root.getFirstChild(); node != null; node = node.getNextSibling()) {
            if ("oMath".equals(node.getLocalName()) || "oMathPara".equals(node.getLocalName())) {
                return render(root);
            }
        }
        return paragraph.getText();
    }

    private static String render(Node node) {
        String name = node.getLocalName();
        if (name == null) return "";
        return switch (name) {
            case "t" -> node.getFirstChild() == null ? "" : node.getFirstChild().getNodeValue();
            case "tab" -> "\t";
            case "br", "cr" -> "\n";
            case "oMath" -> "\\(" + children(node) + "\\)";
            case "f" -> "\\frac{" + part(node, "num") + "}{" + part(node, "den") + "}";
            case "rad" -> {
                String degree = part(node, "deg");
                yield "\\sqrt" + (degree.isBlank() ? "" : "[" + degree + "]") + "{" + part(node, "e") + "}";
            }
            case "sSup", "sSub", "sSubSup" -> part(node, "e")
                    + (name.equals("sSup") ? "" : "_{" + part(node, "sub") + "}")
                    + (name.equals("sSub") ? "" : "^{" + part(node, "sup") + "}");
            default -> children(node);
        };
    }

    private static String part(Node node, String name) {
        for (Node child = node.getFirstChild(); child != null; child = child.getNextSibling()) {
            if (name.equals(child.getLocalName())) return children(child);
        }
        return "";
    }

    private static String children(Node node) {
        StringBuilder text = new StringBuilder();
        for (Node child = node.getFirstChild(); child != null; child = child.getNextSibling()) {
            text.append(render(child));
        }
        return text.toString();
    }
}
