import unittest

from app.security import PerUserMutationLimiter


class MutationRateLimitTests(unittest.TestCase):
    def test_mutation_limit_is_applied_per_subject(self):
        limiter = PerUserMutationLimiter(limit=2, window_seconds=60)
        self.assertTrue(limiter.consume("subject-a", now=100))
        self.assertTrue(limiter.consume("subject-a", now=101))
        self.assertFalse(limiter.consume("subject-a", now=102))
        self.assertTrue(limiter.consume("subject-b", now=102))

    def test_mutation_limit_window_expires(self):
        limiter = PerUserMutationLimiter(limit=1, window_seconds=10)
        self.assertTrue(limiter.consume("subject", now=100))
        self.assertFalse(limiter.consume("subject", now=105))
        self.assertTrue(limiter.consume("subject", now=111))


if __name__ == "__main__":
    unittest.main()
