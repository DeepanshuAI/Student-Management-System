# Student Management System

A student administration application with a React frontend and an Express API. The current code includes student record management, attendance entry, grade management, authentication, and student document uploads.

## Features in the repository

- Sign in and token based API authentication.
- Create, view, update, search, sort, and delete student records.
- Record attendance by course and date.
- Enter grades individually or in batches.
- Upload documents to a student record.
- View dashboard statistics and student details.

The API applies role checks to write operations. The repository includes an example environment file for local configuration.

## Stack and structure

- `frontend/`: React 18, Vite, React Router, Axios, and Tailwind CSS.
- `backend/`: Node.js, Express, MongoDB, and Mongoose.
- `backend/routes/`: authentication, student, attendance, and grade endpoints.
- `backend/models/`: user, student, attendance, and grade schemas.
- `backend/middleware/`: authentication, role checks, validation, and error handling.

The frontend and API are separate applications. The root `vercel.json` configures deployment of the frontend. The API must be run or deployed separately.

## Local development

Prerequisites: Node.js 18 or newer, npm, and a MongoDB connection for the API.

### 1. Configure the API

```bash
cd backend
npm install
```

Copy `.env.example` to `.env` and set `MONGO_URI` and a private `JWT_SECRET`. `PORT` defaults to `5000`; `NODE_ENV` is also read by the server. `CLIENT_ORIGIN` is documented in the example file but the current server uses a wildcard CORS origin, so restrict that setting in the server before a production deployment. Use your own local database and secret values; do not commit `.env`.

Start the API:

```bash
npm run dev
```

The API health route is `http://localhost:5000/api/health`.

### 2. Configure and start the frontend

In a second terminal:

```bash
cd frontend
npm install
```

Create `frontend/.env.local` with the API base URL:

```dotenv
VITE_API_URL=http://localhost:5000/api
```

Then run:

```bash
npm run dev
```

Vite serves the frontend at `http://localhost:3000`. The API client otherwise defaults to the hosted API URL in `frontend/src/api/studentApi.js`.

## Build and checks

```bash
cd frontend
npm run build
```

The frontend package does not define a test or lint script. The backend package does not define a test script; `backend/test_attendance.js` is a standalone script rather than a configured test suite.

## Data and deployment notes

- The API models use MongoDB. JSON files under `backend/data/` are seed/example data; the app's main API routes use Mongoose models.
- Uploaded files are written under `backend/uploads/`; deployments need persistent file storage if uploads must survive redeployments.
- Configure the frontend's `VITE_API_URL` to point at the separately hosted API.
- Use a unique secret and restrict production origins and database access for a real deployment.

## Known limitations

- No automated test suite is configured in the package scripts.
- The repository does not include a checked-in screenshot set.
- The frontend can be built independently; a working end-to-end run also requires a configured API and MongoDB database.

## Maintainer

Deepanshu Yadav · [GitHub](https://github.com/DeepanshuAI) · [LinkedIn](https://linkedin.com/in/deepanshu-yadav-484a82270) · [Portfolio](https://portfo1io-ashen.vercel.app/)
