"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const googleOAuth_1 = require("./services/googleOAuth");
const app_1 = require("./app");
const PORT = Number(process.env.PORT ?? 4000);
(0, googleOAuth_1.registerGoogleOAuth)();
const app = (0, app_1.createApp)();
app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`Backend listening on http://localhost:${PORT}`);
});
