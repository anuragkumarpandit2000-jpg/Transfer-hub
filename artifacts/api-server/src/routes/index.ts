import { Router, type IRouter } from "express";
import healthRouter from "./health";
import sessionsRouter from "./sessions";
import downloadsRouter from "./downloads";
import enhanceRouter from "./enhance";
import videoEnhanceRouter from "./video-enhance";
import audioEnhanceRouter from "./audio-enhance";
import audioSeparateRouter from "./audio-separate";

const router: IRouter = Router();

router.use(healthRouter);
router.use(sessionsRouter);
router.use(downloadsRouter);
router.use(enhanceRouter);
router.use(videoEnhanceRouter);
router.use(audioEnhanceRouter);
router.use(audioSeparateRouter);

export default router;
