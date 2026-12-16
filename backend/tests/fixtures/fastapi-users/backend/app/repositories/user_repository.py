class UserRepository:
    def __init__(self):
        self.rows = {}

    def find_by_email(self, email):
        return next((u for u in self.rows.values() if u.email == email), None)

    def find(self, user_id):
        return self.rows.get(user_id)

    def save(self, data):
        self.rows[len(self.rows) + 1] = data
        return data
