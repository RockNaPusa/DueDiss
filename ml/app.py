import os
from flask import Flask, request, jsonify
try:
    from flask_cors import CORS  # optional: the Node backend calls us server-to-server
except ImportError:
    CORS = None
import pandas as pd
import pickle
from pathlib import Path

app = Flask(__name__)

# Enable CORS
if CORS:
    CORS(app)

# Required input fields
FEATURES = [
    "active_tasks_count",
    "overdue_tasks_count",
    "high_priority_count",
    "win_streak"
]

# Locate the trained model
BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "procrastination_model.pkl"

CSV_PATH = BASE_DIR / "mockdata-for-ml-training.csv"


def train_from_csv():
    """Train the same Decision Tree as train_model.py, straight from the CSV."""
    from sklearn.tree import DecisionTreeClassifier
    data = pd.read_csv(CSV_PATH)
    X = data[FEATURES]
    y = data["risk_level"].astype(str).str.strip()
    tree = DecisionTreeClassifier(max_depth=5, random_state=42)
    tree.fit(X, y)
    return tree


# Load trained AI model. If the .pkl was saved with a different scikit-learn
# version (this happens on Render), retrain it from the CSV instead of crashing.
try:
    with open(MODEL_PATH, "rb") as file:
        model = pickle.load(file)
    print("Loaded model from procrastination_model.pkl")
except Exception as err:
    print(f"Could not load the .pkl ({err}); retraining from the CSV...")
    model = train_from_csv()
    print("Model retrained from mockdata-for-ml-training.csv")



@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "running",
        "service": "DueDiss ML API"
    })


@app.route("/predict", methods=["POST"])
def predict():
    try:
        data = request.get_json(silent=True)

        if not isinstance(data, dict):
            return jsonify({
                "error": "A JSON object is required"
            }), 400

        # Check required fields
        missing = [
            feature for feature in FEATURES
            if feature not in data
        ]

        if missing:
            return jsonify({
                "error": "Missing required fields",
                "missing_fields": missing
            }), 400

        # Prepare input data
        input_data = pd.DataFrame(
            [[data[feature] for feature in FEATURES]],
            columns=FEATURES
        )

        # Validate numeric values
        for feature in FEATURES:
            input_data[feature] = pd.to_numeric(
                input_data[feature],
                errors="raise"
            )

        # Predict risk level
        prediction = model.predict(input_data)[0]

        risk = str(prediction).strip().capitalize()

        # Return exact response required by backend
        return jsonify({
            "risk": risk
        })

    except (ValueError, TypeError):
        return jsonify({
            "error": "Invalid input values"
        }), 400

    except Exception:
        app.logger.exception("Prediction failed")
        return jsonify({
            "error": "Prediction failed"
        }), 500


if __name__ == "__main__":
    # Render (and most hosts) tell us which port to use through the PORT variable.
    # On your own laptop there is no PORT, so we fall back to 5001.
    port = int(os.environ.get("PORT", 5001))
    print(f"Starting DueDiss ML API on port {port}...")
    app.run(host="0.0.0.0", port=port, debug=False)