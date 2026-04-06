import axios from "axios";
import * as dotenv from "dotenv";
dotenv.config();

const payload = `data=${encodeURIComponent(JSON.stringify({
  identifiant: process.env.ED_USERNAME,
  motdepasse: process.env.ED_PASSWORD,
  isRelogin: false,
  typeCompte: "P",
  uuid: "",
  fa: []
}))}`;

axios.post("https://api.ecoledirecte.com/v3/login.awp?v=4", payload, {
  headers: {
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
    "Origin": "https://www.ecoledirecte.com",
    "Referer": "https://www.ecoledirecte.com/"
  }
}).then(r => console.log(JSON.stringify(r.data, null, 2)))
  .catch(e => console.error(e.message));
```

**Ctrl+O** → Entrée → **Ctrl+X**, puis :
```
npx ts-node debug.ts
