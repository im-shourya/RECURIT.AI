from app.services.similarity import THRESHOLD, most_similar

ANSWER = ("I would index the email column because lookups by email dominate the traffic and a "
          "hash index keeps each lookup constant time while the table keeps growing every week")


def test_copy_with_small_edit_is_flagged():
    edited = ANSWER.replace("every week", "every month")
    assert most_similar(edited, [ANSWER]) >= THRESHOLD


def test_different_answer_is_not_flagged():
    other = ("Partition the orders table by month so old partitions can be archived cheaply and "
             "recent queries only scan the small active partition instead of the whole history")
    assert most_similar(ANSWER, [other]) < THRESHOLD


def test_short_answers_are_never_judged():
    assert most_similar("use a hash map", ["use a hash map"]) == 0.0
