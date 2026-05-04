# Supabase setup (one-time)

The backend talks to **Supabase Postgres** for relational data and **Supabase Storage** for the raw uploaded noise/weather files. The frontend never touches Supabase directly.

## 1. Create / open your Supabase project

In the Supabase dashboard, open your project and collect the following from **Project Settings > API**:

- `SUPABASE_URL` (e.g. `https://abcd1234.supabase.co`)
- `service_role` key (under "Project API keys"). **This is secret; it must never appear in the frontend build.**

And from **Project Settings > Database > Connection string**, take the **Connection pooling** URI (port `6543`, user `postgres.<project-ref>`) and adapt it to the SQLAlchemy-psycopg form:

```
postgresql+psycopg://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres
```

Put these three values into `backend/.env` (copy from `.env.example`).

## 2. Create the Storage bucket

In the Supabase dashboard, **Storage > New bucket**:

- Name: `raw-uploads`
- Public: **off** (private). The backend uses the service-role key, which bypasses RLS.

(If you rename the bucket, also update `SUPABASE_STORAGE_BUCKET` in `.env`.)

## 3. Apply the database migrations

From `backend/` (with your virtualenv active and `.env` populated):

```powershell
alembic upgrade head
```

This creates four tables in your Supabase Postgres: `projects`, `locations`, `noise_readings`, `weather_readings`, with the required indexes, FK cascades, and the `pgcrypto` extension (for `gen_random_uuid()`).

## 4. Sanity check

```powershell
uvicorn app.main:app --reload --port 8765
# Then visit http://127.0.0.1:8765/api/health -> {"status":"ok"}
# And http://127.0.0.1:8765/docs for the OpenAPI UI.
```

The first `POST /api/projects` call writes to both your Supabase Postgres tables and the `raw-uploads` Storage bucket - you can verify both from the Supabase dashboard.