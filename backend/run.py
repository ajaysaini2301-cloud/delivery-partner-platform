from app import create_app
from app.utils.db_connection import close_db_pool


if __name__ == "__main__":
    app = create_app()
    try:
        app.run()
    finally:
        close_db_pool()
