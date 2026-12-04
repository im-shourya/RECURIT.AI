"""Reading résumé files and scrubbing contact details."""

import io

import pytest

from app import resume_text


def make_pdf(text: str = "Frontend developer, 2 years React") -> bytes:
    """A one-page text PDF, built by hand so tests need no fixture files."""
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return out


def make_docx(text: str = "Backend developer, 3 years Python") -> bytes:
    from docx import Document

    doc, buf = Document(), io.BytesIO()
    for line in text.splitlines():
        doc.add_paragraph(line)
    doc.save(buf)
    return buf.getvalue()


def encrypted_pdf() -> bytes:
    from pypdf import PdfWriter

    writer, buf = PdfWriter(), io.BytesIO()
    writer.add_blank_page(200, 200)
    writer.encrypt("secret")
    writer.write(buf)
    return buf.getvalue()


def test_pdf_and_docx_text_is_read():
    assert "Acme" in resume_text.extract_text(make_pdf("Frontend developer at Acme"), ".pdf")
    assert "Django" in resume_text.extract_text(make_docx("Python developer\nDjango, 3 years"), ".docx")


@pytest.mark.parametrize("data,ext", [
    (None, ".pdf"),  # encrypted
    (make_docx(), ".pdf"),  # wrong magic bytes for the type
    (b"%PDF-1.4 garbage", ".pdf"),
    (b"PK\x03\x04 not a zip", ".docx"),
])
def test_unreadable_files_raise(data, ext):
    with pytest.raises(resume_text.Unreadable):
        resume_text.extract_text(encrypted_pdf() if data is None else data, ext)


def test_contact_details_are_scrubbed():
    text = (
        "Asha Rao\nasha.rao@mail.com | +91 98765 43210 | (555) 123-4567\n"
        "https://github.com/asha github.com/asha2 https://www.linkedin.com/in/asha "
        "https://asha.dev/blog\n221B Baker Street, London\n"
        "Engineer 2019 - 2023, Node.js and ASP.NET"
    )
    out = resume_text.scrub(text, "asha rao")
    for leak in ("asha.rao@", "98765", "123-4567", "github.com", "linkedin.com", "asha.dev",
                 "Baker", "Asha Rao"):
        assert leak not in out, leak
    assert "github profile" in out and "linkedin profile" in out
    assert "2019 - 2023" in out and "Node.js" in out and "ASP.NET" in out
