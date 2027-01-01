"""Generate disposable fixtures through the same UNO connection used by the worker."""
from pathlib import Path
import os
import sys

script = os.environ.get("COGNIA_TEST_OFFICE_SCRIPT")
sys.path.insert(0, str(Path(script).parent if script else Path(__file__).resolve().parent.parent / "electron"))
from office import office, properties

folder = Path.cwd()
with office(folder) as desktop:
    for kind, extension, file_filter in [
        ("swriter", "docx", "Office Open XML Text"),
        ("scalc", "xlsx", "Calc MS Excel 2007 XML"),
        ("simpress", "pptx", "Impress MS PowerPoint 2007 XML"),
    ]:
        doc = desktop.loadComponentFromURL("private:factory/" + kind, "_blank", 0, properties(Hidden=True))
        if kind == "swriter":
            doc.Text.String = "旧标题"
        elif kind == "scalc":
            sheet = doc.Sheets.getByIndex(0)
            sheet.getCellByPosition(0, 0).Value = 12
            sheet.getCellByPosition(1, 0).Formula = "=A1*2"
        else:
            page = doc.DrawPages.getByIndex(0)
            page.getByIndex(0).String = "旧标题"
        doc.storeToURL((folder / ("sample." + extension)).as_uri(), properties(FilterName=file_filter))
        doc.close(True)
