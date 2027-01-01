"""One LibreOffice process and private profile per authorized operation."""
import contextlib
import json
import math
import os
import re
import secrets
import signal
import subprocess
import sys
import time
from pathlib import Path

try:
    import uno
    from com.sun.star.beans import PropertyValue
    from com.sun.star.connection import NoConnectException
    from com.sun.star.document.MacroExecMode import NEVER_EXECUTE
    from com.sun.star.document.UpdateDocMode import NO_UPDATE
    from com.sun.star.uno import Exception as UnoException
except ImportError:
    sys.exit("内置 Python 无法加载 LibreOffice UNO")


def properties(**kwargs):
    return tuple(PropertyValue(name, 0, value, 0) for name, value in kwargs.items())


def connect(process, resolver, address):
    # A cold Windows profile can take more than ten seconds to initialize.
    # Leave time for the actual document operation inside the worker timeout.
    deadline = time.monotonic() + 45
    while True:
        code = process.poll()
        if code is not None:
            raise RuntimeError(f"LibreOffice 提前退出（退出码 {code}）")
        try:
            return resolver.resolve("uno:" + address)
        except NoConnectException as error:
            if time.monotonic() >= deadline:
                raise RuntimeError("等待 LibreOffice UNO 连接超过 45 秒") from error
            time.sleep(0.2)


@contextlib.contextmanager
def office(folder):
    pipe = "cognia_" + secrets.token_hex(16)
    address = "pipe,name=" + pipe + ";urp;StarOffice.ComponentContext"
    local = uno.getComponentContext()
    resolver = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
    process = subprocess.Popen([
        os.environ["COGNIA_SOFFICE"], "--headless", "--norestore", "--nodefault",
        "--nofirststartwizard", "--nolockcheck", "-env:UserInstallation=" + (folder / "profile").as_uri(),
        "--accept=pipe,name=" + pipe + ";urp;"
    ], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    desktop = None
    try:
        ctx = connect(process, resolver, address)
        desktop = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
        yield desktop
    except UnoException as error:
        # contextlib assigns __traceback__ on rethrow. PyUNO treats that as a
        # remote property write, masking the actual document/bridge failure.
        raise RuntimeError(f"{type(error).__name__} {error.Message}") from error
    finally:
        if desktop:
            with contextlib.suppress(Exception):
                desktop.terminate()
        try:
            process.wait(timeout=2)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def number(args, key, default, minimum=1):
    value = args.get(key, default)
    if type(value) is not int or value < minimum:
        raise ValueError("无效参数 " + key)
    return value


def position(cell):
    match = re.fullmatch(r"([A-Z]{1,3})([1-9][0-9]{0,6})", str(cell).upper())
    if not match:
        raise ValueError("请提供 A1 格式的单元格地址")
    col = 0
    for char in match[1]:
        col = col * 26 + ord(char) - 64
    row = int(match[2])
    if col > 16384 or row > 1048576:
        raise ValueError("单元格地址越界")
    return col - 1, row - 1


def worksheet(doc, args):
    name = args.get("sheet", doc.Sheets.ElementNames[0])
    if not doc.Sheets.hasByName(name):
        raise ValueError("工作表不存在")
    return doc.Sheets.getByName(name)


def inspect(doc, kind, args):
    if kind == "writer":
        offset = number(args, "offset", 0, 0)
        text = doc.Text.String
        end = min(offset + 12000, len(text))
        return dict(length=len(text), offset=offset, nextOffset=end if end < len(text) else None,
                    text=text[offset:end],
                    tables=list(doc.TextTables.ElementNames[:50]))
    if kind == "calc":
        sheet = worksheet(doc, args)
        cursor = sheet.createCursor()
        cursor.gotoEndOfUsedArea(False)
        end = cursor.RangeAddress
        left, top = position(args.get("start", "A1"))
        rows = min(number(args, "rows", 12), 50)
        cols = min(number(args, "cols", 6), 20)
        data = []
        for row in range(top, min(top + rows, end.EndRow + 1)):
            cells = []
            for col in range(left, min(left + cols, end.EndColumn + 1)):
                cell = sheet.getCellByPosition(col, row)
                if cell.Type.value == "FORMULA":
                    cells.append(dict(value=cell.String, formula=cell.Formula))
                else:
                    cells.append(cell.String)
            data.append(cells)
        return dict(sheets=list(doc.Sheets.ElementNames[:100]), sheet=sheet.Name,
                    usedRows=end.EndRow + 1, usedCols=end.EndColumn + 1,
                    start=args.get("start", "A1"), rows=data)
    first = number(args, "slide", 1) - 1
    if first >= doc.DrawPages.Count:
        raise ValueError("页码超出范围")
    pages = []
    for index in range(first, min(first + number(args, "count", 3), first + 8, doc.DrawPages.Count)):
        page = doc.DrawPages.getByIndex(index)
        shapes = []
        for i in range(page.Count):
            shape = page.getByIndex(i)
            if hasattr(shape, "String"):
                shapes.append(dict(shape=i + 1, text=shape.String))
        pages.append(dict(slide=index + 1, shapes=shapes))
    return dict(total=doc.DrawPages.Count, slides=pages)


def change(doc, kind, item):
    if kind == "calc":
        cell = worksheet(doc, item).getCellByPosition(*position(item.get("cell")))
        value = item.get("value")
        if cell.Type.value == "FORMULA":
            raise ValueError("不能覆盖已有公式")
        if type(value) in (int, float) and math.isfinite(value):
            cell.Value = float(value)
        elif isinstance(value, str):
            cell.String = value
        else:
            raise ValueError("单元格只能写入数字或文本")
        return
    old, new = item.get("oldText"), item.get("newText")
    if not isinstance(old, str) or not old or not isinstance(new, str):
        raise ValueError("请提供 oldText 和 newText")
    if kind == "writer":
        search = doc.createSearchDescriptor()
        search.SearchString = old
        search.SearchCaseSensitive = True
        search.SearchRegularExpression = False
        found = doc.findAll(search)
        if not found or found.Count != 1:
            raise ValueError("文档原文必须唯一匹配")
        found.getByIndex(0).String = new
    else:
        page = doc.DrawPages.getByIndex(number(item, "slide", None) - 1)
        shape = page.getByIndex(number(item, "shape", None) - 1)
        if not hasattr(shape, "String") or shape.String.count(old) != 1:
            raise ValueError("幻灯片形状中的原文必须唯一匹配")
        cursor = shape.createTextCursor()
        cursor.gotoStart(False)
        if not cursor.goRight(shape.String.index(old), False) or not cursor.goRight(len(old), True):
            raise ValueError("无法定位文字")
        if cursor.String != old:
            raise ValueError("文字范围与原文不符")
        cursor.String = new


FORMATS = {
    "writer": ("text.TextDocument", {".docx": "Office Open XML Text", ".odt": "writer8"}),
    "calc": ("sheet.SpreadsheetDocument", {".xlsx": "Calc MS Excel 2007 XML", ".ods": "calc8"}),
    "impress": ("presentation.PresentationDocument", {".pptx": "Impress MS PowerPoint 2007 XML", ".odp": "impress8"}),
}


def items(value, limit, name):
    if not isinstance(value, list) or not 1 <= len(value) <= limit:
        raise ValueError(f"{name} 需提供 1 到 {limit} 项")
    return value


def text(value, name, limit=4096):
    if not isinstance(value, str) or not value.strip() or len(value) > limit or "\x00" in value:
        raise ValueError(f"{name} 需提供 1 到 {limit} 个字符")
    return value


def make_writer(doc, args):
    cursor = doc.Text.createTextCursor()

    first = True

    def paragraph(value, style):
        nonlocal first
        if not first:
            doc.Text.insertControlCharacter(cursor, 0, False)
        first = False
        cursor.ParaStyleName = style
        doc.Text.insertString(cursor, text(value, "段落", 32000), False)

    if args.get("title"):
        paragraph(args["title"], "Title")
    for part in items(args.get("paragraphs"), 500, "paragraphs"):
        if isinstance(part, dict):
            if part.get("heading"):
                paragraph(part["heading"], "Heading 1")
            part = part.get("text")
        paragraph(part, "Text body")


def make_calc(doc, args):
    for index, data in enumerate(items(args.get("sheets"), 32, "sheets")):
        name = text(data.get("name", f"Sheet{index + 1}"), "name", 31)
        if re.search(r'[\\/:?*\[\]]', name):
            raise ValueError("工作表名不合法")
        if index:
            doc.Sheets.insertNewByName(name, index)
        sheet = doc.Sheets.getByIndex(index)
        sheet.Name = name
        rows = items(data.get("rows"), 5000, "rows")
        matrix = []
        for row in rows:
            for cell in items(row, 128, "单元格"):
                if not (isinstance(cell, str) or type(cell) in (float, int) and math.isfinite(cell)):
                    raise ValueError("单元格需要文本或数字")
            matrix.append(row)
        width = max(map(len, matrix))
        area = sheet.getCellRangeByPosition(0, 0, width - 1, len(matrix) - 1)
        area.setDataArray(tuple(tuple(row + [""] * (width - len(row))) for row in matrix))
        header = sheet.getCellRangeByPosition(0, 0, width - 1, 0)
        header.CellBackColor = 0x17345B
        header.CharColor = 0xFFFFFF
        header.CharWeight = 150.0
        area.Columns.OptimalWidth = True


def add_slide(doc, args, slide, first=False):
    from com.sun.star.awt import Point, Size
    from com.sun.star.drawing.FillStyle import SOLID
    from com.sun.star.drawing.LineStyle import NONE
    from com.sun.star.drawing.TextFitToSizeType import AUTOFIT

    page = doc.DrawPages.getByIndex(0) if first else doc.DrawPages.insertNewByIndex(doc.DrawPages.Count)
    while page.Count:
        page.remove(page.getByIndex(0))
    theme = args.get("theme", {})
    color = theme.get("accent", "#176B87")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        raise ValueError("accent 应为 #RRGGBB")
    accent = int(color[1:], 16)
    font = text(theme.get("font", "Liberation Sans"), "font", 80)
    cover = slide.get("layout") == "cover"
    ink = 0xFFFFFF if cover else 0x172F49
    scale = min(page.Width / 28000, page.Height / 15750)

    def box(x, y, w, h, fill=None, label=None, size=18, fg=ink, bold=False, image=None):
        kind = "GraphicObjectShape" if image else "RectangleShape" if fill is not None else "TextShape"
        shape = doc.createInstance("com.sun.star.drawing." + kind)
        page.add(shape)
        shape.setPosition(Point(round(x * page.Width / 28000), round(y * page.Height / 15750)))
        shape.setSize(Size(round(w * page.Width / 28000), round(h * page.Height / 15750)))
        shape.LineStyle = NONE
        if image:
            shape.GraphicURL = image
            pixels = shape.Graphic.SizePixel
            if not pixels.Width or not pixels.Height:
                raise ValueError("图片分辨率无效")
            bounds = shape.getSize()
            pos = shape.getPosition()
            ratio = min(bounds.Width / pixels.Width, bounds.Height / pixels.Height)
            width, height = round(pixels.Width * ratio), round(pixels.Height * ratio)
            shape.setSize(Size(width, height))
            shape.setPosition(Point(pos.X + (bounds.Width - width) // 2, pos.Y + (bounds.Height - height) // 2))
            return
        if fill is not None:
            shape.FillStyle = SOLID
            shape.FillColor = fill
            # Impress exports the theme reference instead of the RGB value if inherited.
            if shape.PropertySetInfo.hasPropertyByName("FillColorTheme"):
                shape.FillColorTheme = -1
        if label:
            shape.TextAutoGrowHeight = False
            shape.TextFitToSize = AUTOFIT
            shape.String = label
            cursor = shape.createTextCursor()
            cursor.gotoEnd(True)
            for suffix in ("", "Asian"):
                setattr(cursor, "CharHeight" + suffix, float(size * scale))
                setattr(cursor, "CharWeight" + suffix, 150.0 if bold else 100.0)
                if "font" in theme or not suffix:
                    setattr(cursor, "CharFontName" + suffix, font)
            cursor.CharColor = fg

    title = text(slide.get("title"), "title", 160)
    visual = [key for key in ("image", "table", "chart") if key in slide]
    if len(visual) > 1:
        raise ValueError("每页只支持一种配图、表格或图表")
    bullets = slide.get("bullets", [])
    if bullets:
        items(bullets, 8, "bullets")
    simple = cover and not visual and not bullets
    box(0, 0, 28000, 15750, 0x132F49 if cover else 0xFAFCFE)
    box(1400, 4750 if simple else 850, 2800, 180, accent)
    box(1250, 5300 if simple else 1250, 25500, 2850 if simple else 1900,
        label=title, size=38 if simple else 29, bold=True)
    y = 3500
    if slide.get("subtitle"):
        box(1300, 8450 if simple else 3160, 25400, 1700 if simple else 1050,
            label=text(slide["subtitle"], "subtitle", 240), size=20 if simple else 16)
        y = 4550
    h = 14300 - y
    for i, bullet in enumerate(bullets):
        step = h // max(4, len(bullets))
        box(1430, y + i * step + 350, 230, 230, accent)
        box(1920, y + i * step, 10200 if visual else 24600, step - 100,
            label=text(bullet, "bullet", 320), size=18 if visual else 20)
    x = 13000 if bullets else 1450
    w = 26500 - x
    if "image" in slide:
        n = number(slide, "image", None) - 1
        if n >= len(args["images"]):
            raise ValueError("image 需要对应 images 列表中的图片编号")
        box(x, y, w, h, image=(Path.cwd() / args["images"][n]).as_uri())
    if "table" in slide:
        table = items(slide["table"], 9, "table")
        cols = len(items(table[0], 6, "表头"))
        row_h = h // max(len(table), 4)
        for i, row in enumerate(table):
            if len(row) != cols:
                raise ValueError("表格各行列数必须一致")
            for j, value in enumerate(row):
                box(x + j * (w // cols), y + i * row_h, w // cols - 38, row_h - 38,
                    accent if not i else 0xE7EFF5 if i % 2 else 0xFFFFFF,
                    str(value), 14, 0xFFFFFF if not i else 0x172F49, not i)
    if "chart" in slide:
        bars = items(slide["chart"], 8, "chart")
        values = [bar.get("value") for bar in bars]
        if any(type(v) not in (int, float) or not math.isfinite(v) or v < 0 for v in values):
            raise ValueError("柱状图需要非负有限数值")
        step = h // max(4, len(bars))
        for i, bar in enumerate(bars):
            pos = y + i * step
            box(x, pos, w * .31, step, label=text(bar.get("label"), "label", 60), size=15)
            if bar["value"]:
                box(x + w * .32, pos + 160, max(10, w * .47 * (bar["value"] / max(values))), 480, accent)
            box(x + w * .8, pos, w * .2, step, label=str(bar["value"]), size=15, bold=True)
    box(24800, 14550, 1850, 820, label=str(doc.DrawPages.Count).zfill(2), size=12)


def summary(doc, kind):
    if kind == "writer":
        return dict(characters=len(doc.Text.String), pages=doc.CurrentController.PageCount)
    if kind == "calc":
        return dict(sheets=doc.Sheets.Count)
    return dict(slides=doc.DrawPages.Count)


def load(desktop, uri, kind, readonly):
    doc = desktop.loadComponentFromURL(uri, "_blank", 0, properties(
        Hidden=True, Silent=True, ReadOnly=readonly, MacroExecutionMode=NEVER_EXECUTE, UpdateDocMode=NO_UPDATE))
    if not doc:
        raise ValueError("无法打开文件，请检查格式、密码及文件完整性")
    if not doc.supportsService("com.sun.star." + FORMATS[kind][0]):
        doc.close(True)
        raise ValueError("文件内容与扩展名不符")
    return doc


def verify_content(doc, kind, args, titles):
    if kind == "impress":
        for i, title in titles:
            page = doc.DrawPages.getByIndex(i)
            if not any(title in getattr(page.getByIndex(j), "String", "") for j in range(page.Count)):
                raise ValueError(f"未能复核第 {i + 1} 页标题")
    elif args["operation"] == "office_create":
        if kind == "writer":
            body = doc.Text.String
            for part in args["paragraphs"]:
                if (part["text"] if isinstance(part, dict) else part) not in body:
                    raise ValueError("文档正文复核失败")
        else:
            for index, data in enumerate(args["sheets"]):
                sheet = doc.Sheets.getByIndex(index)
                rows = data["rows"]
                width = max(map(len, rows))
                saved = sheet.getCellRangeByPosition(0, 0, width - 1, len(rows) - 1).getDataArray()
                for i, row in enumerate(rows):
                    for value, actual in zip(row, saved[i]):
                        if value == actual:
                            continue
                        if (type(value) in (float, int) and type(actual) in (float, int)
                                and math.isclose(value, actual, rel_tol=1e-14)):
                            continue
                        raise ValueError(f"工作表 {sheet.Name} 第 {i + 1} 行复核失败")


def retryable(error):
    # A Windows UNO bridge can be disposed while LibreOffice is shutting down.
    # The operation is retried once with a fresh process and private profile.
    if type(error).__name__ in {
        "DisposedException",
        "NoConnectException",
        "ConnectionSetupException",
        "BootstrapException",
    }:
        return True
    message = str(error).lower()
    return any(marker in message for marker in ("disposed", "bridge", "提前退出", "uno 连接"))


def run_once(args):
    folder = Path.cwd()
    operation = args["operation"]
    kind = next(k for k, (_, formats) in FORMATS.items() if args["extension"] in formats)
    source = "private:factory/s" + kind if operation == "office_create" else (folder / ("input" + args["extension"])).as_uri()
    fmt = args["format"]
    output = folder / ("output" + fmt)
    titles = []
    with office(folder) as desktop:
        doc = load(desktop, source, kind, operation in ("office_read", "office_convert"))
        try:
            if operation == "office_read":
                return inspect(doc, kind, args)
            if operation == "office_create":
                if kind == "writer":
                    make_writer(doc, args)
                elif kind == "calc":
                    make_calc(doc, args)
                else:
                    for i, slide in enumerate(items(args.get("slides"), 100, "slides")):
                        add_slide(doc, args, slide, first=i == 0)
                        titles.append((i, slide["title"]))
            elif operation == "office_edit":
                for item in items(args.get("changes"), 50, "changes"):
                    if kind == "impress" and "appendSlide" in item:
                        add_slide(doc, args, item["appendSlide"])
                        titles.append((doc.DrawPages.Count - 1, item["appendSlide"]["title"]))
                    else:
                        change(doc, kind, item)
            before = summary(doc, kind)
            file_filter = kind + "_pdf_Export" if fmt == ".pdf" else FORMATS[kind][1][fmt]
            doc.storeToURL(output.as_uri(), properties(FilterName=file_filter, Overwrite=False))
        finally:
            doc.close(True)
        if fmt == ".pdf":
            with output.open("rb") as pdf:
                if pdf.read(5) != b"%PDF-":
                    raise ValueError("导出 PDF 失败")
                pdf.seek(max(0, output.stat().st_size - 1024))
                if b"%%EOF" not in pdf.read():
                    raise ValueError("PDF 输出不完整")
            return dict(verified=True, verification="PDF header and EOF", source=before)
        saved = load(desktop, output.as_uri(), kind, True)
        try:
            after = summary(saved, kind)
            if kind != "writer" and before != after:
                raise ValueError("导出前后页数或表格数量不一致")
            verify_content(saved, kind, args, titles)
            return dict(verified=True, **after)
        finally:
            saved.close(True)


def run(args):
    for attempt in range(2):
        try:
            return run_once(args)
        except Exception as error:
            if attempt or not retryable(error):
                raise
            fmt = args.get("format")
            if isinstance(fmt, str):
                (Path.cwd() / ("output" + fmt)).unlink(missing_ok=True)
            time.sleep(0.5)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    try:
        request = json.load(sys.stdin)
        result = json.dumps(run(request), ensure_ascii=False)
        if request["operation"] == "office_read":
            start = number(request, "pageOffset", 0, 0)
            if start >= len(result):
                raise ValueError("无效的 Office 分页位置")
            limit = min(32000, max(6000, number(request, "pageSize", 16000)))
            if start or len(result.encode("utf-16-le")) > limit * 2:
                end = min(start + limit - 150, len(result))
                while True:
                    page = json.dumps(dict(pageOffset=start, nextPageOffset=end if end < len(result) else None,
                                           page=result[start:end]), ensure_ascii=False)
                    if len(page.encode("utf-16-le")) <= limit * 2:
                        result = page
                        break
                    end = start + (end - start) * 3 // 4
        print(result)
    except FileNotFoundError:
        sys.exit("未找到内置 LibreOffice 组件")
    except Exception as error:
        sys.exit("Office 处理失败 " + str(error)[:400])
