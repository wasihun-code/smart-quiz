import io

from app import ExtractionError, extract_text_from_pdf_bytes, extract_text_from_url


class MockResponse:
    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        return None


def test_extract_text_from_url_strips_non_visible_content(monkeypatch):
    def fake_get(*args, **kwargs):
        return MockResponse(
            """
            <html>
              <head><style>.x{display:none;}</style></head>
              <body>
                <script>alert('x')</script>
                <h1>Quiz Bank</h1>
                <p>Visible content</p>
              </body>
            </html>
            """
        )

    monkeypatch.setattr("app.requests.get", fake_get)
    text = extract_text_from_url("https://example.com")

    assert "Quiz Bank" in text
    assert "Visible content" in text
    assert "alert" not in text


class MockPdfPage:
    def __init__(self, text):
        self._text = text

    def extract_text(self):
        return self._text


class MockPdfReader:
    def __init__(self, file_obj):
        self.pages = [
            MockPdfPage("1. Sample question\na) One\nb) Two\n"),
            MockPdfPage("c) Three\nd) Four\nAnswer: b"),
        ]


def test_extract_text_from_pdf_bytes_reads_text(monkeypatch):
    monkeypatch.setattr("app.PdfReader", MockPdfReader)
    text = extract_text_from_pdf_bytes(b"%PDF-mock")

    assert "Sample question" in text
    assert "Answer: b" in text


def test_batch_extract_endpoint_returns_results_and_warnings(client, monkeypatch):
    def fake_extract_text_from_url(url):
        if "bad" in url:
            raise ExtractionError("failed url")
        return "1. URL question\na) One\nb) Two\nc) Three\nd) Four\nAnswer: a"

    def fake_extract_text_from_pdf_file(uploaded_file):
        if uploaded_file.filename == "bad.pdf":
            raise ExtractionError("failed pdf")
        return "1. PDF question\na) One\nb) Two\nc) Three\nd) Four\nAnswer: b"

    monkeypatch.setattr("app.extract_text_from_url", fake_extract_text_from_url)
    monkeypatch.setattr("app.extract_text_from_pdf_file", fake_extract_text_from_pdf_file)

    response = client.post(
        "/batch-extract",
        data={
            "collection_name": "Batch Set",
            "urls": ["https://example.com/good", "https://example.com/bad"],
            "files": [
                (io.BytesIO(b"%PDF-good"), "good.pdf"),
                (io.BytesIO(b"%PDF-bad"), "bad.pdf"),
            ],
        },
        content_type="multipart/form-data",
    )

    assert response.status_code == 200
    payload = response.get_json()
    assert payload["collection_name"] == "Batch Set"
    assert payload["created_count"] == 2
    assert len(payload["results"]) == 2
    assert len(payload["warnings"]) == 2
