# DueDiss
A gamified workflow and task manager that combats procrastination using AI roasts and meme rewards.

## How to run (3 terminals)

**Terminal 1 – ML API (Python, port 5001)**
```
cd ml
pip install -r requirements.txt
python app.py
```

**Terminal 2 – Backend (Node/Express, port 5000)**
```
cd backend
npm install
npm start
```
Wait for `MongoDB connected` and `Server running on http://localhost:5000`.
Roasts from `ml/DueDiss_Roast_Collection.csv` load into MongoDB automatically the first time.

**Terminal 3 – Frontend (React/Vite, port 5173)**
```
cd frontend
npm install
npm run dev
```
Open http://localhost:5173, sign up, and start adding tasks.

## Architecture
- `frontend/` React + Vite: login/sign up, dashboard, Hall of Fame/Shame, badges, roaster.ai
- `backend/` Express + MongoDB (Mongoose) + JWT auth: our own REST API
- `ml/` Flask + scikit-learn: procrastination risk model (`POST /predict`)
- External APIs: Google Gemini (AI roasts), Giphy (victory memes)
