from app.palpites import payouts


def test_split_is_proportional():
    assert payouts([(1, 0, 100), (2, 0, 300), (3, 1, 400)], 0) == {1: 200, 2: 600}


def test_nobody_right_gives_back():
    assert payouts([(1, 0, 100), (2, 1, 50)], 2) == {1: 100, 2: 50}


def test_everybody_right_gets_ten_percent():
    assert payouts([(1, 0, 100), (2, 0, 15)], 0) == {1: 110, 2: 17}


def test_empty():
    assert payouts([], 0) == {}
