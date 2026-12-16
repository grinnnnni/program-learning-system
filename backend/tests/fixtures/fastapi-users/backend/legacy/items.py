from flask import Blueprint, Flask, abort, jsonify

bp = Blueprint("items", __name__, url_prefix="/items")


@bp.route("/<int:item_id>", methods=["GET", "DELETE"])
def item(item_id):
    if item_id < 0:
        abort(404)
    return jsonify({"id": item_id})


app = Flask(__name__)
app.register_blueprint(bp, url_prefix="/v2")
