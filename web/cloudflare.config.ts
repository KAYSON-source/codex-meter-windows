import {defineConfig,bindings} from "cf/config";
import * as entrypoint from "./worker.js" with {type:"cf-worker"};
export default defineConfig({worker:{name:"codex-meter-trio",compatibilityDate:"2026-12-17",entrypoint,env:{DATA:bindings.kv({id:process.env.METER_KV})}}});
