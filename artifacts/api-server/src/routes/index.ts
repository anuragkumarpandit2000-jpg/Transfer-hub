import { Router, type IRouter } from "express";
import healthRouter from "./health";
import sessionsRouter from "./sessions";
import downloadsRouter from "./downloads";
import enhanceRouter from "./enhance";

const router: IRouter = Router();

router.use(healthRouter);
router.use(sessionsRouter);
router.use(downloadsRouter);
router.use(enhanceRouter);

export default router;
