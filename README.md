# Personal Dashboard

Responsive desktop, tablet, and iPhone Progressive Web App (PWA) for tracking workstreams, tasks, steps, reminders, and calendars.

## Host on GitHub Pages (iPhone Web App + Desktop Browser)

1. Push this repository to GitHub (the **GitHub** button in AI Studio does this for you).
2. In your GitHub repository, open **Settings -> Pages**.
3. Under **Build and deployment -> Source**, select **GitHub Actions**.
4. The included `.github/workflows/deploy.yml` workflow builds `dist/` automatically and publishes your site at `https://<your-username>.github.io/<your-repo>/`.

### Install on iPhone / iPad (iOS Web App)
1. Open the published GitHub Pages URL in **Safari** on your iPhone.
2. Tap **Install** in the header (or tap Safari's **Share** icon).
3. Tap **Add to Home Screen** to launch it full-screen like a native iOS app with offline support.

### Install on Laptop / Desktop Browser
- Open the URL in **Chrome**, **Edge**, or **Safari**.
- Click **Install App** in the top bar (Chrome/Edge) or **File -> Add to Dock** (macOS Safari).
- All edits save locally in IndexedDB/localStorage and can be backed up or moved between devices using **Export / Import JSON Backup** in the top-right menu.

## Optional Full-Stack Mode (Live Cross-Device Sync & CORS Calendar Proxy)

If you run the bundled Node server instead of static GitHub Pages:

```bash
npm install
npm run build
NODE_ENV=production npm start
```
