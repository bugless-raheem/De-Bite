import { Router, type IRouter } from "express";
import healthRouter from "./health";
import menuRouter from "./menu";
import ordersRouter from "./orders";
import adminRouter from "./admin";
import adminNotificationsRouter from "./admin-notifications";

const router: IRouter = Router();

router.use(healthRouter);
router.use(menuRouter);
router.use(ordersRouter);
router.use(adminRouter);
router.use(adminNotificationsRouter);

export default router;
