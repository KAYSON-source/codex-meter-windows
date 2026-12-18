import {defineConfig,bindings,exports} from "cf/config";
import * as entrypoint from "./worker.js" with {type:"cf-worker"};
export default defineConfig({worker:{name:"codex-meter-trio",compatibilityDate:"2026-12-17",entrypoint,exports:{UploadLog:exports.durableObject({storage:"sqlite"})},env:{LOGIN_LIMIT:bindings.rateLimit({namespace:"19462018",simple:{limit:8,period:60}}),DATA:bindings.kv({id:process.env.METER_KV})}}});
