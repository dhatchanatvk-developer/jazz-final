# JAZZ Perfume Store

Node/Express + MongoDB storefront with:

- User authentication (register/login/token profile)
- Razorpay payment integration (order + signature verification)
- Protected order placement and customer lookup
- Modern responsive UI for shop, checkout, about, and contact pages

## Project Structure

```text
public/
  index.html
  about.html
  contact.html
  css/
  js/
  images/
server.js
package.json
Dockerfile
render.yaml
.env.example
```

## Environment Variables

Copy `.env.example` and set your values:

- `PORT` (default `3000`)
- `MONGODB_URI` (default `mongodb://127.0.0.1:27017`)
- `MONGODB_DB` (default `jazz_perfume_store`)
- `JWT_SECRET` (required for production)
- `AUTH_TOKEN_TTL_HOURS` (default `168`)
- `RAZORPAY_KEY_ID` (required for Razorpay)
- `RAZORPAY_KEY_SECRET` (required for Razorpay)

If Razorpay keys are not set, checkout still works with Cash on Delivery.

## Run Locally

From `C:\Users\dhatc\Downloads\perfume-main\perfume-main`:

PowerShell:

- `npm.cmd install`
- `$env:MONGODB_URI="mongodb://127.0.0.1:27017"`
- `$env:MONGODB_DB="jazz_perfume_store"`
- `$env:JWT_SECRET="replace_with_long_random_secret"`
- `$env:RAZORPAY_KEY_ID="rzp_test_xxxxxxxxxx"`
- `$env:RAZORPAY_KEY_SECRET="xxxxxxxxxxxxxxxx"`
- `npm.cmd start`

Open `http://localhost:3000`.

## API Endpoints

### Auth

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me` (Bearer token)

### Catalog

- `GET /api/products`

### Payments

- `GET /api/payments/config`
- `POST /api/payments/razorpay/order` (Bearer token)
- `POST /api/payments/razorpay/verify` (Bearer token)

### Orders

- `POST /api/orders` (Bearer token)
- `GET /api/orders` (Bearer token)
- `GET /api/orders/:orderCode` (Bearer token)
- `GET /api/customers/:orderCode` (Bearer token)

### Health

- `GET /api/health`

## Deploy Live (Render)

1. Push this project to GitHub.
2. Create a MongoDB Atlas cluster and copy its connection string.
3. Create a Razorpay account and obtain `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
4. In Render, create a new Web Service from your GitHub repo.
5. Render will auto-detect `render.yaml`; set secret env vars in Render dashboard:
   - `MONGODB_URI`
   - `JWT_SECRET`
   - `RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`
6. Deploy and open the generated Render URL.

## Docker Deployment

Build and run:

- `docker build -t jazz-perfume-store .`
- `docker run -p 3000:3000 --env-file .env jazz-perfume-store`

## Notes

- Orders and customer details are scoped per authenticated user.
- Existing `database/` SQLite files are legacy and not used by the current backend.
