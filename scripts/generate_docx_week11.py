import os
import re
import docx
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

COLOR_PRIMARY = RGBColor(0x1E, 0x3A, 0x8A)      # Deep Navy Blue
COLOR_TITLE_DARK = RGBColor(0x0F, 0x17, 0x2A)   # Dark Slate
COLOR_SUBTITLE = RGBColor(0x25, 0x63, 0xEB)     # Royal Blue
COLOR_TEXT = RGBColor(0x1E, 0x29, 0x3B)         # Slate 800
COLOR_CODE = RGBColor(0x0F, 0x4C, 0x81)         # Accent Blue for inline code


def set_cell_props(cell, fill_hex=None, align_center=False):
    tcPr = cell._tc.get_or_add_tcPr()
    if fill_hex:
        shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
        tcPr.append(shd)
    tcMar = parse_xml(f'''
        <w:tcMar {nsdecls("w")}>
            <w:top w:w="100" w:type="dxa"/>
            <w:bottom w:w="100" w:type="dxa"/>
            <w:left w:w="140" w:type="dxa"/>
            <w:right w:w="140" w:type="dxa"/>
        </w:tcMar>
    ''')
    tcPr.append(tcMar)
    for p in cell.paragraphs:
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(2)
        p.paragraph_format.line_spacing = 1.15
        if align_center:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER


def set_table_borders(table, color="CBD5E1", sz="4"):
    tblPr = table._tbl.tblPr
    borders = parse_xml(f'''
        <w:tblBorders {nsdecls("w")}>
            <w:top w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>
            <w:left w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>
            <w:bottom w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>
            <w:right w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>
            <w:insideH w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>
            <w:insideV w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>
        </w:tblBorders>
    ''')
    tblPr.append(borders)


def clean_md_links(text):
    return re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', text)


def add_formatted_runs(p, text, font_size=11, base_color=COLOR_TEXT, default_bold=False):
    text = clean_md_links(text)
    text = text.replace('$\\rightarrow$', '→').replace('→', '→')
    token_pattern = re.compile(r'(\*\*[^*]+\*\*|`[^`]+`)')
    pos = 0
    for match in token_pattern.finditer(text):
        if match.start() > pos:
            plain = text[pos:match.start()]
            r = p.add_run(plain)
            r.font.name = "Times New Roman"
            r.font.size = Pt(font_size)
            r.bold = default_bold
            r.font.color.rgb = base_color
        tok = match.group(0)
        if tok.startswith('**') and tok.endswith('**'):
            r = p.add_run(tok[2:-2])
            r.font.name = "Times New Roman"
            r.font.size = Pt(font_size)
            r.bold = True
            r.font.color.rgb = base_color
        elif tok.startswith('`') and tok.endswith('`'):
            r = p.add_run(tok[1:-1])
            r.font.name = "Consolas"
            r.font.size = Pt(max(9, font_size - 1))
            r.bold = default_bold
            r.font.color.rgb = COLOR_CODE if base_color != RGBColor(0xFF, 0xFF, 0xFF) else base_color
        pos = match.end()
    if pos < len(text):
        r = p.add_run(text[pos:])
        r.font.name = "Times New Roman"
        r.font.size = Pt(font_size)
        r.bold = default_bold
        r.font.color.rgb = base_color


def add_table(doc, rows):
    if not rows or len(rows) < 2:
        return
    headers = [c.strip() for c in rows[0].strip('|').split('|')]
    data_rows = []
    for raw in rows[2:]:
        cols = [c.strip() for c in raw.strip('|').split('|')]
        if len(cols) < len(headers):
            cols += [''] * (len(headers) - len(cols))
        data_rows.append(cols[:len(headers)])

    table = doc.add_table(rows=1 + len(data_rows), cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(table)

    for idx, h in enumerate(headers):
        cell = table.rows[0].cells[idx]
        cell.text = ""
        p = cell.paragraphs[0]
        add_formatted_runs(p, h, font_size=10, base_color=RGBColor(0xFF, 0xFF, 0xFF), default_bold=True)
        set_cell_props(cell, fill_hex="1E3A8A", align_center=True)

    for r_idx, row_vals in enumerate(data_rows):
        fill_hex = "F8FAFC" if r_idx % 2 == 1 else None
        is_total = "TỔNG CỘNG" in row_vals[0].upper()
        if is_total:
            fill_hex = "EFF6FF"
        for c_idx, val in enumerate(row_vals):
            cell = table.rows[r_idx + 1].cells[c_idx]
            cell.text = ""
            p = cell.paragraphs[0]
            add_formatted_runs(p, val, font_size=10, base_color=COLOR_TEXT, default_bold=is_total)
            align_c = c_idx in (1, 2) and len(headers) >= 4
            set_cell_props(cell, fill_hex=fill_hex, align_center=align_c)

    p_sp = doc.add_paragraph()
    p_sp.paragraph_format.space_before = Pt(0)
    p_sp.paragraph_format.space_after = Pt(4)


def convert_md_to_docx(md_path, output_path):
    with open(md_path, 'r', encoding='utf-8') as f:
        lines = [line.rstrip('\n') for line in f]

    doc = docx.Document()
    section = doc.sections[0]
    section.top_margin = Cm(2.0)
    section.bottom_margin = Cm(2.0)
    section.left_margin = Cm(3.0)
    section.right_margin = Cm(2.0)

    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line or line == '---':
            i += 1
            continue

        if line.startswith('|'):
            table_lines = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                table_lines.append(lines[i].strip())
                i += 1
            add_table(doc, table_lines)
            continue

        if line.startswith('# '):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(8)
            r = p.add_run(line[2:].strip())
            r.font.name = "Times New Roman"
            r.font.size = Pt(16)
            r.bold = True
            r.font.color.rgb = COLOR_PRIMARY
        elif line.startswith('## '):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(12)
            p.paragraph_format.space_after = Pt(6)
            r = p.add_run(line[3:].strip())
            r.font.name = "Times New Roman"
            r.font.size = Pt(14)
            r.bold = True
            r.font.color.rgb = COLOR_PRIMARY
        elif line.startswith('### '):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(8)
            p.paragraph_format.space_after = Pt(4)
            r = p.add_run(line[4:].strip())
            r.font.name = "Times New Roman"
            r.font.size = Pt(12)
            r.bold = True
            r.font.color.rgb = COLOR_SUBTITLE
        elif line.startswith('#### '):
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(6)
            p.paragraph_format.space_after = Pt(3)
            r = p.add_run(line[5:].strip())
            r.font.name = "Times New Roman"
            r.font.size = Pt(11.5)
            r.bold = True
            r.font.color.rgb = COLOR_TITLE_DARK
        elif line.startswith('- '):
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(0.6)
            p.paragraph_format.space_before = Pt(1)
            p.paragraph_format.space_after = Pt(3)
            p.paragraph_format.line_spacing = 1.15
            add_formatted_runs(p, "• " + line[2:].strip(), font_size=11)
        elif re.match(r'^  -\s+', lines[i]):
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Cm(1.2)
            p.paragraph_format.space_before = Pt(1)
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = 1.15
            add_formatted_runs(p, "◦ " + line[2:].strip(), font_size=10.5)
        else:
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(4)
            p.paragraph_format.line_spacing = 1.15
            add_formatted_runs(p, line, font_size=11)

        i += 1

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    doc.save(output_path)
    print(f"Generated: {output_path}")


if __name__ == "__main__":
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    md_file = os.path.join(base_dir, "docs", "BAO_CAO_TIEN_DO_TUAN_11.md")
    out_file = os.path.join(base_dir, "docs", "BÁO CÁO TIẾN ĐỘ TUẦN 11.docx")
    convert_md_to_docx(md_file, out_file)
