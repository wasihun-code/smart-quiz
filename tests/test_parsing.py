from app import parse_mcqs


def test_parse_mcqs_handles_sanfoundry_format():
    sample = """
    1. What is a data structure?
    a) A compiler
    b) A way to organize data
    c) A network cable
    d) A CPU instruction
    View Answer
    Answer: b
    Explanation: Data structures organize data efficiently.

    2. Which structure uses FIFO?
    a) Stack
    b) Tree
    c) Queue
    d) Graph
    Answer: c
    """

    questions = parse_mcqs(sample)

    assert len(questions) == 2
    assert questions[0]["question"] == "What is a data structure?"
    assert questions[0]["options"][1] == "A way to organize data"
    assert questions[0]["correct"] == 1
    assert questions[0]["explanation"] == "Data structures organize data efficiently."
    assert questions[1]["correct"] == 2
