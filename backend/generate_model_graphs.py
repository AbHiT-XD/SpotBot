import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
from pathlib import Path

from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import OneHotEncoder
from sklearn.pipeline import Pipeline
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import r2_score, mean_absolute_error, mean_squared_error


DATA_PATH = "spotbot_historical_data.csv"
OUTPUT_DIR = Path("model_performance_graphs")
OUTPUT_DIR.mkdir(exist_ok=True)

df = pd.read_csv(DATA_PATH)

df["timestamp"] = pd.to_datetime(df["timestamp"])
df = df.sort_values("timestamp").reset_index(drop=True)

df["month"] = df["timestamp"].dt.month
df["day"] = df["timestamp"].dt.day

target = "occupancy_percentage"

features = [
    "area",
    "day_of_week",
    "hour",
    "is_weekend",
    "month",
    "day"
]

X = df[features]
y = df[target]

split_index = int(len(df) * 0.8)

X_train = X.iloc[:split_index]
X_test = X.iloc[split_index:]
y_train = y.iloc[:split_index]
y_test = y.iloc[split_index:]

categorical_features = ["area"]
numeric_features = ["day_of_week", "hour", "is_weekend", "month", "day"]

try:
    encoder = OneHotEncoder(handle_unknown="ignore", sparse_output=False)
except TypeError:
    encoder = OneHotEncoder(handle_unknown="ignore", sparse=False)

preprocessor = ColumnTransformer(
    transformers=[
        ("area_encoder", encoder, categorical_features),
        ("numeric", "passthrough", numeric_features),
    ]
)

model = Pipeline(
    steps=[
        ("preprocessor", preprocessor),
        ("regressor", RandomForestRegressor(
            n_estimators=200,
            max_depth=12,
            random_state=42
        )),
    ]
)

model.fit(X_train, y_train)
y_pred = model.predict(X_test)

r2 = r2_score(y_test, y_pred)
mae = mean_absolute_error(y_test, y_pred)
rmse = np.sqrt(mean_squared_error(y_test, y_pred))

print("Model Performance")
print("-----------------")
print(f"R² Score : {r2:.4f}")
print(f"MAE      : {mae:.4f}")
print(f"RMSE     : {rmse:.4f}")


# ---------------------------------------------------
# 1. Actual vs Predicted Occupancy
# ---------------------------------------------------
plt.figure(figsize=(7, 5))
plt.scatter(y_test, y_pred, color="royalblue", alpha=0.6, edgecolors="black")
plt.plot(
    [y_test.min(), y_test.max()],
    [y_test.min(), y_test.max()],
    color="crimson",
    linestyle="--",
    linewidth=2,
    label="Ideal Prediction"
)
plt.xlabel("Actual Occupancy (%)")
plt.ylabel("Predicted Occupancy (%)")
plt.title("Actual vs Predicted Occupancy")
plt.legend()
plt.grid(True, linestyle="--", alpha=0.4)
plt.tight_layout()
plt.savefig(OUTPUT_DIR / "figure_5_1_actual_vs_predicted.png", dpi=300)
plt.close()


# ---------------------------------------------------
# 2. Prediction Error Distribution
# ---------------------------------------------------
errors = y_test - y_pred

plt.figure(figsize=(7, 5))
plt.hist(errors, bins=30, color="darkorange", edgecolor="black", alpha=0.8)
plt.axvline(0, color="red", linestyle="--", linewidth=2, label="Zero Error")
plt.xlabel("Prediction Error (Actual - Predicted)")
plt.ylabel("Frequency")
plt.title("Prediction Error Distribution")
plt.legend()
plt.grid(True, linestyle="--", alpha=0.4)
plt.tight_layout()
plt.savefig(OUTPUT_DIR / "figure_5_2_error_distribution.png", dpi=300)
plt.close()


# ---------------------------------------------------
# 3. Feature Importance Graph
# ---------------------------------------------------
ohe = model.named_steps["preprocessor"].named_transformers_["area_encoder"]
area_feature_names = list(ohe.get_feature_names_out(categorical_features))

all_feature_names = area_feature_names + numeric_features
importances = model.named_steps["regressor"].feature_importances_

feature_importance_df = pd.DataFrame({
    "Feature": all_feature_names,
    "Importance": importances
}).sort_values("Importance", ascending=True)

plt.figure(figsize=(8, 5))
plt.barh(
    feature_importance_df["Feature"],
    feature_importance_df["Importance"],
    color="seagreen",
    edgecolor="black"
)
plt.xlabel("Importance Score")
plt.ylabel("Feature")
plt.title("Random Forest Feature Importance")
plt.grid(True, axis="x", linestyle="--", alpha=0.4)
plt.tight_layout()
plt.savefig(OUTPUT_DIR / "figure_5_3_feature_importance.png", dpi=300)
plt.close()


# ---------------------------------------------------
# 4. Performance Metrics Chart
# ---------------------------------------------------
metrics_df = pd.DataFrame({
    "Metric": ["R² Score", "MAE", "RMSE"],
    "Value": [r2, mae, rmse]
})

metric_colors = ["mediumpurple", "tomato", "goldenrod"]

plt.figure(figsize=(7, 5))
bars = plt.bar(
    metrics_df["Metric"],
    metrics_df["Value"],
    color=metric_colors,
    edgecolor="black"
)

plt.ylabel("Value")
plt.title("Model Performance Metrics")
plt.grid(True, axis="y", linestyle="--", alpha=0.4)

for bar, value in zip(bars, metrics_df["Value"]):
    plt.text(
        bar.get_x() + bar.get_width() / 2,
        bar.get_height(),
        f"{value:.3f}",
        ha="center",
        va="bottom"
    )

plt.tight_layout()
plt.savefig(OUTPUT_DIR / "figure_5_4_performance_metrics.png", dpi=300)
plt.close()

print("\nGraphs saved successfully in:", OUTPUT_DIR)