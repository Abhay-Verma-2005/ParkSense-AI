# ParkSense Client

Angular client project. The current dashboard data source is a browser-only demo store; the .NET service is maintained separately in `../parksense-service`.

## Run

```sh
npm install
npm start
npm run build
```

The shared `app-logo` uses `public/favicon.svg`, so the same mark appears in the browser tab and across the app. The landing page defers its WebGL hero until idle and visible, and runs its animation only while scrolling or resizing.
