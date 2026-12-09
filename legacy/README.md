# Simple Auth with Node.js

A minimal, clean authentication application built with **Node.js**, **Express**, **SQLite3**, **Bcrypt**, and **JWT**.

## Features
- **Clean White Page Design**: Pure white minimalist interface.
- **Simple Authentication**:
  - Sign Up (Registration with email & password)
  - Sign In (Login with email & password)
  - Passwords securely hashed with `bcryptjs`
  - JSON Web Tokens (JWT) for secure authentication
- **Dashboard**:
  - After sign up or sign in, immediately transitions to a white page with **Dashboard** text on it.
  - Sign Out button to return to the authentication view.
- **Persistent Storage**:
  - Lightweight SQLite database (`users.db`).

## Quick Start
```bash
npm start
```
Open **[http://localhost:4000](http://localhost:4000)** (or `http://localhost:3000`) in your browser.
