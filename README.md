# Smart Quiz

Smart Quiz is an intelligent, high-focus study tool that converts website URLs or uploaded PDFs into interactive study sessions. It features a modern "Zen-style" UI, SQLite persistence, and an Anki-inspired spaced repetition algorithm to ensure you master every question.

## 🚀 Features

- **Smart Extraction**: Seamlessly extracts multiple-choice questions from URLs and PDF files.
- **AI-Powered Generation**: Leverages OpenAI to generate high-quality questions from any raw text source.
- **Spaced Repetition Loop**: Intelligent quiz engine that repeats incorrect or unconfident answers until they are mastered.
- **Full-Screen "Zen" Mode**: A distraction-free mobile-responsive layout for focused learning.
- **Study Dashboard**: Real-time tracking of Mastered, Remaining, and Total questions.
- **Advanced Management**: Organize your learning into Subjects and Collections with full CRUD support.
- **Automatic Migration**: Seamlessly transitions data from legacy browser storage to a secure SQLite database.

## 🛠️ Technology Stack

- **Backend**: Flask (Python), Flask-SQLAlchemy (SQLite)
- **Frontend**: Vanilla JS, Bootstrap 5, Modern CSS (Glassmorphism)
- **Extraction**: BeautifulSoup4, PyPDF
- **AI**: OpenAI API integration

## 📦 Installation & Setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/yourusername/smart-quiz.git
   cd smart-quiz
   ```

2. **Create a virtual environment**:
   ```bash
   python -m venv .venv
   source .venv/bin/activate  # Windows: .venv\Scripts\activate
   ```

3. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

4. **Configure environment**:
   Create a `.env` file in the root directory:
   ```env
   FLASK_SECRET_KEY=your_secret_key
   OPENAI_API_KEY=your_openai_api_key  # Optional, for AI generation
   DATABASE_URL=sqlite:///smart_quiz.db
   ```

5. **Run the application**:
   ```bash
   flask --app app run --debug
   ```

## 📖 Usage Guide

1. **Import**: Go to the **Import** tab, paste a URL or upload a PDF, and click "Extract MCQs".
2. **Review**: Preview the extracted questions, name your quiz, and save it to a Subject.
3. **Manage**: Use the **Subjects** tab to navigate your library. Rename, move, or delete collections as needed.
4. **Study**: Click "Take Quiz" or "Redo". In quiz mode:
   - Use **1-4** or **Double-tap** to answer.
   - Use **N/P** or **Arrows** to navigate.
   - Mark **Confident?** (Shortcut: `Y`) to master a question and remove it from the loop.
   - Correct answers progress automatically after a short delay; wrong answers show explanations.

## 🌍 Deployment

### Deploying to Render / Heroku
Smart Quiz is production-ready with a `Procfile` and `wsgi.py`.
- **Build Command**: `pip install -r requirements.txt`
- **Start Command**: `gunicorn wsgi:app`

## 📄 License
This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🤝 Contributing
Contributions are welcome! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for details.
