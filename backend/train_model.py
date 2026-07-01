import argparse
import json
import os
from datetime import datetime, timezone

import joblib
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import r2_score, mean_absolute_error
from sklearn.model_selection import train_test_split


def load_and_preprocess_data(csv_path: str):
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"CSV file not found at: {csv_path}")

    df = pd.read_csv(csv_path)

    required_columns = {
        "timestamp",
        "area",
        "day_of_week",
        "hour",
        "is_weekend",
        "occupied_spots",
        "available_spots",
        "occupancy_percentage",
    }
    missing = required_columns - set(df.columns)
    if missing:
        raise ValueError(f"Missing required columns in CSV: {missing}")

    # One-hot encode the 'area' column
    df = pd.get_dummies(df, columns=["area"], drop_first=False)

    # Target variable
    y = df["occupancy_percentage"]

    # Features: drop columns we don't want to train on
    X = df.drop(
        columns=[
            "timestamp",
            "occupied_spots",
            "available_spots",
            "occupancy_percentage",
        ]
    )

    return X, y


def train_model(X, y, test_size: float = 0.2, random_state: int = 42):
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=test_size, random_state=random_state
    )

    model = RandomForestRegressor(
        n_estimators=200,
        max_depth=None,
        random_state=random_state,
        n_jobs=-1,
    )

    model.fit(X_train, y_train)

    y_pred = model.predict(X_test)
    r2 = r2_score(y_test, y_pred)
    mae = mean_absolute_error(y_test, y_pred)

    return model, r2, mae


def save_artifacts(model, feature_columns, model_path: str, features_path: str):
    joblib.dump(model, model_path)
    joblib.dump(list(feature_columns), features_path)


def save_metadata(
    metadata_path: str,
    feature_columns,
    r2: float,
    mae: float,
):
    metadata = {
        "model_name": "RandomForestRegressor",
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "feature_count": len(feature_columns),
        "features": list(feature_columns),
        "metrics": {
            "r2": round(float(r2), 6),
            "mae": round(float(mae), 6),
        },
    }
    with open(metadata_path, "w", encoding="utf-8") as handle:
        json.dump(metadata, handle, indent=2)


def main():
    parser = argparse.ArgumentParser(
        description="Train RandomForest model for parking occupancy prediction."
    )
    parser.add_argument(
        "--csv-path",
        type=str,
        default="spotbot_historical_data.csv",
        help="Path to the input CSV file.",
    )
    parser.add_argument(
        "--model-path",
        type=str,
        default="parking_model.pkl",
        help="Output path for the trained model.",
    )
    parser.add_argument(
        "--features-path",
        type=str,
        default="model_features.pkl",
        help="Output path for the feature columns list.",
    )
    parser.add_argument(
        "--metadata-path",
        type=str,
        default="model_metadata.json",
        help="Output path for model metadata JSON.",
    )
    args = parser.parse_args()

    print(f"Loading and preprocessing data from: {args.csv_path}")
    X, y = load_and_preprocess_data(args.csv_path)

    print("Training model...")
    model, r2, mae = train_model(X, y)

    print(f"Model evaluation on test set:")
    print(f"  R² score: {r2:.4f}")
    print(f"  MAE:      {mae:.4f}")

    print(f"Saving model to: {args.model_path}")
    print(f"Saving feature columns to: {args.features_path}")
    print(f"Saving metadata to: {args.metadata_path}")
    save_artifacts(model, X.columns, args.model_path, args.features_path)
    save_metadata(args.metadata_path, X.columns, r2, mae)

    print("Training and export complete.")


if __name__ == "__main__":
    main()
