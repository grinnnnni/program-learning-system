from ..repositories.user_repository import UserRepository


class UserService:
    def __init__(self):
        self.repo = UserRepository()

    def create(self, data):
        if self.repo.find_by_email(data.email):
            raise ValueError("duplicate email")
        elif not data.name:
            raise ValueError("name required")
        return self.repo.save(data)

    def get(self, user_id):
        return self.repo.find(user_id)


user_service = UserService()
