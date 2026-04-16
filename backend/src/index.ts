import "dotenv/config";
import { registerGoogleOAuth } from "./services/googleOAuth";
import { createApp } from "./app";

const PORT = Number(process.env.PORT ?? 4000);

registerGoogleOAuth();

const app = createApp();

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Backend listening on http://localhost:${PORT}`);
});

