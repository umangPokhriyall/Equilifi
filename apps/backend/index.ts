import express from "express";
import userRouter from "./src/routes/user";

const app = express();

app.use(express.json());

app.use("/v1/user", userRouter);

app.listen(3000, () => {
    console.log("Backend server is running on port 3000");
})