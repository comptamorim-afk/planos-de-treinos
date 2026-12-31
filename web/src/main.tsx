import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow/700.css";
import "@fontsource/barlow-condensed/700.css";
import "./styles.css";

import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth";
import { Avatar } from "./components/ui";
import Account from "./pages/Account";
import DrillEditorPage from "./pages/DrillEditor";
import Drills from "./pages/Drills";
import Home from "./pages/Home";
import Login from "./pages/Login";
import { Forgot, Reset } from "./pages/PasswordReset";
import Register from "./pages/Register";

function Loading() {
  return <main className="auth"><p className="mute">Carregando…</p></main>;
}

function Private() {
  const { status, user, logout } = useAuth();
  const loc = useLocation();
  if (status === "loading") return <Loading />;
  if (status === "out") return <Navigate to="/entrar" replace state={{ from: loc.pathname }} />;
  return (
    <>
      <header className="top">
        <Link to="/" className="brand"><img src="/icon.svg" alt="" width={30} height={30} /><span>Facility Soccer</span></Link>
        <nav className="row">
          <NavLink to="/" end>Início</NavLink>
          <NavLink to="/treinos">Treinos</NavLink>
          <NavLink to="/conta" aria-label="Minha conta"><Avatar src={user!.avatar} name={user!.username} /></NavLink>
          <button className="ghost small" onClick={() => void logout()}>Sair</button>
        </nav>
      </header>
      <main className="page"><Outlet /></main>
    </>
  );
}

function Public({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  if (status === "loading") return <Loading />;
  if (status === "in") return <Navigate to="/" replace />;
  return children;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/entrar" element={<Public><Login /></Public>} />
          <Route path="/cadastro" element={<Public><Register /></Public>} />
          <Route path="/esqueci-senha" element={<Public><Forgot /></Public>} />
          <Route path="/redefinir-senha" element={<Reset />} />
          <Route element={<Private />}>
            <Route path="/" element={<Home />} />
            <Route path="/treinos" element={<Drills />} />
            <Route path="/treinos/novo" element={<DrillEditorPage />} />
            <Route path="/treinos/:id" element={<DrillEditorPage />} />
            <Route path="/conta" element={<Account />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
