import React from "react";
import ReactDOM from "react-dom/client";
import { ToastHost } from "./components/ui/Feedback";
import App from "./App";
import "./styles/galaxy.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ToastHost />
    <App />
  </React.StrictMode>
);
