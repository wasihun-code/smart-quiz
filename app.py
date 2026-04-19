import io
import json
import logging
import os
import re
from datetime import datetime
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import requests
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
from flask_sqlalchemy import SQLAlchemy
from openai import OpenAI
from pypdf import PdfReader

db = SQLAlchemy()

class Subject(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    collections = db.relationship('Collection', backref='subject', lazy=True, cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "created_at": self.created_at.isoformat(),
            "collections": [c.to_dict() for c in self.collections]
        }

class Collection(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey('subject.id'), nullable=False)
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    quizzes = db.relationship('Quiz', backref='collection', lazy=True, cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "subject_id": self.subject_id,
            "created_at": self.created_at.isoformat(),
            "quizzes": [q.to_dict() for q in self.quizzes]
        }

class Quiz(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    collection_id = db.Column(db.Integer, db.ForeignKey('collection.id'), nullable=False)
    source = db.Column(db.String(50))
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    questions = db.relationship('Question', backref='quiz', lazy=True, cascade="all, delete-orphan")

    def to_dict(self):
        return {
            "id": self.id,
            "title": self.title,
            "collection_id": self.collection_id,
            "source": self.source,
            "created_at": self.created_at.isoformat(),
            "questions": [q.to_dict() for q in self.questions]
        }

class Question(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    quiz_id = db.Column(db.Integer, db.ForeignKey('quiz.id'), nullable=False)
    question_text = db.Column(db.Text, nullable=False)
    options = db.Column(db.JSON, nullable=False)
    correct_index = db.Column(db.Integer, nullable=False)
    explanation = db.Column(db.Text)

    def to_dict(self):
        return {
            "id": self.id,
            "quiz_id": self.quiz_id,
            "question": self.question_text,
            "options": self.options,
            "correct": self.correct_index,
            "explanation": self.explanation
        }

QUESTION_RE = re.compile(r"^\s*(\d+)\.\s+(.*)")
OPTION_RE = re.compile(r"^\s*([a-dA-D])\)\s+(.*)")
ANSWER_RE = re.compile(r"^\s*Answer:\s*([a-dA-D])\b")
EXPLANATION_RE = re.compile(r"^\s*Explanation:\s*(.*)")
DISALLOWED_SCHEMES = {"file", "ftp", "gopher", "javascript", "data"}
DEFAULT_TIMEOUT = 15


def create_app() -> Flask:
    load_dotenv()
    app = Flask(__name__)
    app.config["SECRET_KEY"] = os.getenv("FLASK_SECRET_KEY", "dev-secret-key")
    app.config["SQLALCHEMY_DATABASE_URI"] = os.getenv("DATABASE_URL", "sqlite:///smart_quiz.db")
    app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    app.config["MAX_CONTENT_LENGTH"] = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024
    app.config["OPENAI_MODEL"] = os.getenv("OPENAI_MODEL", "gpt-4o-mini")

    db.init_app(app)
    with app.app_context():
        db.create_all()

    logging.basicConfig(
        level=getattr(logging, os.getenv("LOG_LEVEL", "INFO").upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    app.logger.setLevel(getattr(logging, os.getenv("LOG_LEVEL", "INFO").upper(), logging.INFO))

    @app.after_request
    def set_security_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self' https://cdn.jsdelivr.net; "
            "style-src 'self' https://cdn.jsdelivr.net 'unsafe-inline'; "
            "script-src 'self' https://cdn.jsdelivr.net; "
            "img-src 'self' data:; "
            "font-src 'self' https://cdn.jsdelivr.net; "
            "connect-src 'self'; "
            "object-src 'none'; "
            "base-uri 'self'; "
            "form-action 'self'"
        )
        return response

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/api/data")
    def get_data():
        subjects = Subject.query.order_by(Subject.name).all()
        return jsonify([s.to_dict() for s in subjects])

    @app.post("/api/subjects")
    def create_subject():
        name = request.json.get("name", "").strip()
        if not name:
            return error_response("Subject name is required.", 400)
        
        subject = Subject(name=name)
        db.session.add(subject)
        db.session.commit()
        return jsonify(subject.to_dict()), 201

    @app.put("/api/subjects/<int:id>")
    def update_subject(id):
        subject = Subject.query.get_or_404(id)
        name = request.json.get("name", "").strip()
        if not name:
            return error_response("Subject name is required.", 400)
        
        subject.name = name
        db.session.commit()
        return jsonify(subject.to_dict())

    @app.delete("/api/subjects/<int:id>")
    def delete_subject(id):
        subject = Subject.query.get_or_404(id)
        db.session.delete(subject)
        db.session.commit()
        return "", 204

    @app.post("/api/collections")
    def create_collection():
        payload = request.json
        name = payload.get("name", "").strip()
        subject_id = payload.get("subject_id")
        quizzes_data = payload.get("quizzes", [])

        if not name or not subject_id:
            return error_response("Name and subject_id are required.", 400)

        collection = Collection(name=name, subject_id=subject_id)
        db.session.add(collection)
        db.session.flush()

        for q_data in quizzes_data:
            quiz = Quiz(
                title=q_data.get("title", "Imported Quiz"),
                collection_id=collection.id,
                source=q_data.get("source", "URL"),
                created_at=datetime.fromisoformat(q_data["createdAt"]) if "createdAt" in q_data else datetime.utcnow()
            )
            db.session.add(quiz)
            db.session.flush()

            for qst_data in q_data.get("questions", []):
                question = Question(
                    quiz_id=quiz.id,
                    question_text=qst_data["question"],
                    options=qst_data["options"],
                    correct_index=qst_data["correct"],
                    explanation=qst_data.get("explanation")
                )
                db.session.add(question)
        
        db.session.commit()
        return jsonify(collection.to_dict()), 201

    @app.put("/api/collections/<int:id>")
    def update_collection(id):
        collection = Collection.query.get_or_404(id)
        payload = request.json
        if "name" in payload:
            collection.name = payload["name"].strip()
        if "subject_id" in payload:
            collection.subject_id = payload["subject_id"]
        
        db.session.commit()
        return jsonify(collection.to_dict())

    @app.delete("/api/collections/<int:id>")
    def delete_collection(id):
        collection = Collection.query.get_or_404(id)
        db.session.delete(collection)
        db.session.commit()
        return "", 204

    @app.delete("/api/quizzes/<int:id>")
    def delete_quiz(id):
        quiz = Quiz.query.get_or_404(id)
        collection_id = quiz.collection_id
        db.session.delete(quiz)
        db.session.commit()
        
        # If collection is empty, delete it
        collection = Collection.query.get(collection_id)
        if collection and not collection.quizzes:
            db.session.delete(collection)
            db.session.commit()
            
        return "", 204

    @app.post("/api/migrate")
    def migrate_data():
        data = request.json
        # Expecting structure similar to create_empty_data() in JS
        subjects_map = {} # old_id -> new_id
        
        # 1. Create Subjects
        for old_id, s_data in data.get("subjects", {}).items():
            # Check if subject with this name already exists
            existing = Subject.query.filter_by(name=s_data["name"]).first()
            if existing:
                subjects_map[old_id] = existing.id
            else:
                subject = Subject(name=s_data["name"])
                db.session.add(subject)
                db.session.flush()
                subjects_map[old_id] = subject.id
        
        # 2. Create Collections
        for old_id, c_data in data.get("collections", {}).items():
            new_subject_id = subjects_map.get(c_data["subjectId"])
            if not new_subject_id:
                # Fallback to Uncategorized if it exists or create it
                uncat = Subject.query.filter_by(name="Uncategorized").first()
                if not uncat:
                    uncat = Subject(name="Uncategorized")
                    db.session.add(uncat)
                    db.session.flush()
                new_subject_id = uncat.id
            
            collection = Collection(
                name=c_data["name"],
                subject_id=new_subject_id,
                created_at=datetime.fromisoformat(c_data["createdAt"]) if "createdAt" in c_data else datetime.utcnow()
            )
            db.session.add(collection)
            db.session.flush()

            for q_data in c_data.get("quizzes", []):
                quiz = Quiz(
                    title=q_data.get("title", "Imported Quiz"),
                    collection_id=collection.id,
                    source=q_data.get("source", "URL"),
                    created_at=datetime.fromisoformat(q_data["createdAt"]) if "createdAt" in q_data else datetime.utcnow()
                )
                db.session.add(quiz)
                db.session.flush()

                for qst_data in q_data.get("questions", []):
                    question = Question(
                        quiz_id=quiz.id,
                        question_text=qst_data["question"],
                        options=qst_data["options"],
                        correct_index=qst_data["correct"],
                        explanation=qst_data.get("explanation")
                    )
                    db.session.add(question)
        
        db.session.commit()
        return jsonify({"message": "Migration successful"}), 200

    @app.post("/extract")
    def extract():
        url = (request.form.get("url") or "").strip()
        uploaded_file = request.files.get("file")

        if not url and not uploaded_file:
            return error_response("Provide a website URL or upload a PDF file.", 400)

        try:
            if url:
                text = extract_text_from_url(url)
                source = "url"
                source_label = url
            else:
                text = extract_text_from_pdf_file(uploaded_file)
                source = "pdf"
                source_label = uploaded_file.filename
        except InvalidInputError as exc:
            return error_response(str(exc), 400)
        except ExtractionError as exc:
            if url:
                return error_response(
                    f"{exc} You can try the PDF upload fallback instead.",
                    422,
                    extra={"fallback": "pdf"},
                )
            return error_response(str(exc), 422)
        except Exception:
            app.logger.exception("Unexpected extraction failure")
            return error_response("Unexpected extraction failure.", 500)

        questions = parse_mcqs(text)
        return jsonify(
            {
                "message": "Content extracted successfully.",
                "source": source,
                "source_label": source_label,
                "text": text,
                "questions": questions,
                "question_count": len(questions),
                "parse_warning": None
                if questions
                else "No valid MCQs were found. Try the AI generation option.",
            }
        )

    @app.post("/batch-extract")
    def batch_extract():
        collection_name = (request.form.get("collection_name") or "").strip()
        urls = [item.strip() for item in request.form.getlist("urls") if item.strip()]
        uploaded_files = [item for item in request.files.getlist("files") if item and item.filename]

        if not collection_name:
            return error_response("Collection name is required for batch import.", 400)
        if not urls and not uploaded_files:
            return error_response("Provide at least one URL or PDF file for batch import.", 400)

        results = []
        warnings = []

        for url in urls:
            try:
                text = extract_text_from_url(url)
                questions = parse_mcqs(text)
                if not questions:
                    warnings.append(f"No valid MCQs found for URL: {url}")
                    continue
                results.append(
                    {
                        "source": "url",
                        "source_label": url,
                        "text": text,
                        "questions": questions,
                        "question_count": len(questions),
                    }
                )
            except (InvalidInputError, ExtractionError) as exc:
                warnings.append(f"{url}: {exc}")

        for uploaded_file in uploaded_files:
            try:
                text = extract_text_from_pdf_file(uploaded_file)
                questions = parse_mcqs(text)
                if not questions:
                    warnings.append(f"No valid MCQs found for PDF: {uploaded_file.filename}")
                    continue
                results.append(
                    {
                        "source": "pdf",
                        "source_label": uploaded_file.filename,
                        "text": text,
                        "questions": questions,
                        "question_count": len(questions),
                    }
                )
            except (InvalidInputError, ExtractionError) as exc:
                warnings.append(f"{uploaded_file.filename}: {exc}")

        return jsonify(
            {
                "collection_name": collection_name,
                "results": results,
                "created_count": len(results),
                "warnings": warnings,
            }
        )

    @app.post("/parse")
    def parse():
        payload = request.get_json(silent=True) or {}
        text = (payload.get("text") or "").strip()
        if not text:
            return error_response("Request body must include non-empty text.", 400)

        questions = parse_mcqs(text)
        if not questions:
            return error_response(
                "No valid MCQs were found. Try the AI generation option.",
                422,
            )
        return jsonify({"questions": questions, "question_count": len(questions)})

    @app.post("/generate-ai")
    def generate_ai():
        payload = request.get_json(silent=True) or {}
        text = (payload.get("text") or "").strip()

        if not text:
            return error_response("Request body must include non-empty text.", 400)

        api_key = os.getenv("OPENAI_API_KEY")
        if not api_key:
            return error_response("OPENAI_API_KEY is not configured.", 503)

        try:
            questions = generate_ai_questions(text, app.config["OPENAI_MODEL"], api_key)
        except AIError as exc:
            return error_response(str(exc), 502)
        except Exception:
            app.logger.exception("Unexpected AI generation failure")
            return error_response("Unexpected AI generation failure.", 500)

        return jsonify({"questions": questions, "question_count": len(questions)})

    @app.get("/health")
    def health():
        return jsonify({"status": "ok"})

    return app


class InvalidInputError(Exception):
    pass


class ExtractionError(Exception):
    pass


class AIError(Exception):
    pass


def error_response(message: str, status_code: int, extra: Optional[Dict[str, Any]] = None):
    payload = {"error": message}
    if extra:
        payload.update(extra)
    return jsonify(payload), status_code


def validate_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme.lower() in DISALLOWED_SCHEMES:
        raise InvalidInputError("Unsupported URL scheme.")
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise InvalidInputError("Enter a valid http or https URL.")
    return url


def extract_text_from_url(url: str) -> str:
    validate_url(url)
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
        )
    }

    try:
        response = requests.get(url, headers=headers, timeout=DEFAULT_TIMEOUT)
        response.raise_for_status()
    except requests.RequestException as exc:
        raise ExtractionError(f"Could not fetch the URL: {exc}") from exc

    soup = BeautifulSoup(response.text, "html.parser")
    for selector in ("script", "style", "noscript", "svg", "iframe"):
        for tag in soup.select(selector):
            tag.decompose()
    for image in soup.select("img"):
        alt_text = image.get("alt", "").strip()
        placeholder = f"[Image: {alt_text}]" if alt_text else "[Image: refer to original source]"
        image.replace_with(placeholder)

    text = soup.get_text(separator="\n")
    cleaned = clean_extracted_text(text)
    if not cleaned:
        raise ExtractionError("The page did not contain extractable text.")
    return cleaned


def extract_text_from_pdf_file(uploaded_file) -> str:
    if uploaded_file is None or not uploaded_file.filename:
        raise InvalidInputError("No file was uploaded.")
    if not uploaded_file.filename.lower().endswith(".pdf"):
        raise InvalidInputError("Only PDF files are allowed.")

    data = uploaded_file.read()
    if not data:
        raise InvalidInputError("Uploaded PDF is empty.")

    try:
        return extract_text_from_pdf_bytes(data)
    except RuntimeError as exc:
        raise ExtractionError(str(exc)) from exc


def extract_text_from_pdf_bytes(data: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(data))
        pages = [extract_pdf_page_text(page) for page in reader.pages]
    except Exception as exc:
        raise RuntimeError("Failed to parse the PDF file.") from exc

    cleaned = clean_extracted_text("\n".join(pages))
    if not cleaned:
        raise RuntimeError("The PDF did not contain extractable text.")
    return cleaned


def extract_pdf_page_text(page) -> str:
    text = page.extract_text() or ""
    image_count = 0
    try:
        image_count = len(page.images)
    except Exception:
        image_count = 0

    if image_count:
        text = f"{text}\n[Image: refer to original source]"
    return text


def clean_extracted_text(text: str) -> str:
    lines = [line.rstrip() for line in text.splitlines()]
    return "\n".join(lines).strip()


def normalize_space(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def parse_mcqs(text: str) -> List[Dict[str, Any]]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    questions: List[Dict[str, Any]] = []
    current: Optional[Dict[str, Any]] = None
    current_option: Optional[str] = None
    in_explanation = False

    def finalize():
        nonlocal current, current_option, in_explanation
        if not current:
            return
        if len(current["options"]) == 4 and current["correct"] is not None and current["question"]:
            questions.append(
                {
                    "question": normalize_space(current["question"]),
                    "options": [normalize_space(current["options"][letter]) for letter in ("a", "b", "c", "d")],
                    "correct": current["correct"],
                    "explanation": normalize_space(current["explanation"]) if current["explanation"] else "",
                }
            )
        current = None
        current_option = None
        in_explanation = False

    for line in lines:
        q_match = QUESTION_RE.match(line)
        if q_match:
            finalize()
            current = {
                "question": q_match.group(2),
                "options": {},
                "correct": None,
                "explanation": "",
            }
            continue

        if current is None:
            continue

        option_match = OPTION_RE.match(line)
        if option_match:
            letter = option_match.group(1).lower()
            current["options"][letter] = option_match.group(2)
            current_option = letter
            in_explanation = False
            continue

        answer_match = ANSWER_RE.match(line)
        if answer_match:
            current["correct"] = ord(answer_match.group(1).lower()) - ord("a")
            current_option = None
            in_explanation = False
            continue

        explanation_match = EXPLANATION_RE.match(line)
        if explanation_match:
            current["explanation"] = explanation_match.group(1)
            current_option = None
            in_explanation = True
            continue

        if line.lower() == "view answer":
            continue

        if in_explanation:
            current["explanation"] = f'{current["explanation"]} {line}'.strip()
            continue

        if current_option and current_option in current["options"]:
            current["options"][current_option] = f'{current["options"][current_option]} {line}'.strip()
            continue

        current["question"] = f'{current["question"]} {line}'.strip()

    finalize()
    return questions


def strip_code_fences(text: str) -> str:
    fence_match = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
    return fence_match.group(1).strip() if fence_match else text.strip()


def validate_question_payload(payload: Any) -> List[Dict[str, Any]]:
    if not isinstance(payload, list) or not payload:
        raise AIError("AI response did not contain a valid question array.")

    normalized = []
    for item in payload:
        if not isinstance(item, dict):
            raise AIError("AI response contained an invalid question item.")

        question = normalize_space(str(item.get("question", "")))
        options = item.get("options")
        correct = item.get("correct")
        explanation = normalize_space(str(item.get("explanation", "")))

        if not question or not isinstance(options, list) or len(options) != 4:
            raise AIError("AI response contained an invalid question format.")
        if not isinstance(correct, int) or correct < 0 or correct > 3:
            raise AIError("AI response contained an invalid correct answer index.")

        normalized.append(
            {
                "question": question,
                "options": [normalize_space(str(option)) for option in options],
                "correct": correct,
                "explanation": explanation,
            }
        )
    return normalized


def generate_ai_questions(text: str, model: str, api_key: str) -> List[Dict[str, Any]]:
    client = OpenAI(api_key=api_key)
    prompt = (
        "You are given source material. Generate a JSON array of multiple-choice questions. "
        "Each item must contain question, options, correct, explanation. "
        "Rules: options must be an array of exactly 4 strings. correct must be a 0-based index. "
        "Return JSON only.\n\nSource material:\n"
        f"{text[:12000]}"
    )

    try:
        response = client.responses.create(model=model, input=prompt, temperature=0.2)
        raw_text = response.output_text
    except Exception as exc:
        raise AIError(f"AI request failed: {exc}") from exc

    try:
        data = json.loads(strip_code_fences(raw_text))
    except json.JSONDecodeError as exc:
        raise AIError("AI response was not valid JSON.") from exc

    return validate_question_payload(data)


app = create_app()


if __name__ == "__main__":
    app.run(debug=True)
