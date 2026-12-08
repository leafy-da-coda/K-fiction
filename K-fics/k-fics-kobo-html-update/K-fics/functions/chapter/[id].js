import { handler } from "../_lib.js";
export function onRequest(context) { return handler(context.request, context.env, { params: { path: ["chapter", context.params.id] } }); }
