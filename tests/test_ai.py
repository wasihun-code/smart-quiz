from app import generate_ai_questions


class MockResponsesAPI:
    def create(self, **kwargs):
        class Response:
            output_text = """
            [
              {
                "question": "What does FIFO stand for?",
                "options": ["Fast In Fast Out", "First In First Out", "First Index Final Output", "Final In Final Out"],
                "correct": 1,
                "explanation": "Queues follow first in, first out."
              }
            ]
            """

        return Response()


class MockOpenAIClient:
    def __init__(self, api_key):
        self.api_key = api_key
        self.responses = MockResponsesAPI()


def test_generate_ai_questions_returns_valid_payload(monkeypatch):
    monkeypatch.setattr("app.OpenAI", MockOpenAIClient)
    questions = generate_ai_questions("Queues use FIFO.", "gpt-4o-mini", "test-key")

    assert len(questions) == 1
    assert questions[0]["correct"] == 1


def test_generate_ai_endpoint(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setattr("app.OpenAI", MockOpenAIClient)

    response = client.post("/generate-ai", json={"text": "Queues use FIFO."})

    assert response.status_code == 200
    payload = response.get_json()
    assert payload["question_count"] == 1
