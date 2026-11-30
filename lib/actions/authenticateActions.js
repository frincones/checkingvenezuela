import { z } from "zod";
import { signIn } from "../auth";
import { redirect } from "next/navigation";
import { headers } from "next/headers";

/**
 * Traduce un error de autenticacion a un mensaje apto para el visitante.
 *
 * POR QUE EXISTE
 * ==============
 * `result.error.message` se devolvia tal cual al navegador. Cuando el proveedor
 * de autenticacion falla por causas de infraestructura, ese texto es suyo y no
 * del producto: durante la restriccion de egress del 2026-11-27 la pantalla de
 * login mostraba literalmente "Service for this project is restricted due to
 * the following violations: exceed_egress_quota. The project owner must upgrade
 * their plan or remove spend caps to restore service." Un visitante leia el
 * nombre del proveedor, la palabra "violations" y una instruccion de pagar.
 *
 * Esto NO es contingencia y no se revierte el 4 de diciembre: cualquier caida
 * del proveedor (502, 503, mantenimiento) produciria una fuga equivalente.
 *
 * CRITERIO
 * ========
 * Se discrimina por codigo HTTP, no por texto, porque el texto cambia con el
 * proveedor y el idioma. 400 y 401 son del usuario (credenciales) y se dejan
 * pasar con el mensaje de siempre. Cualquier otro codigo es del servicio y se
 * sustituye por un mensaje generico; el detalle real va al log del servidor,
 * donde si sirve para diagnosticar.
 */
function mensajeDeErrorDeAcceso(error) {
  const status = Number(error?.status) || 0;
  const esDelUsuario = status === 400 || status === 401;

  if (esDelUsuario) {
    return error?.message || "Email or password is incorrect";
  }

  // Fallo del servicio: no se expone nada del proveedor.
  console.error("[auth] fallo del proveedor de autenticacion:", {
    status,
    message: error?.message,
  });
  return "We can't sign you in right now. Please try again in a few minutes.";
}

export async function authenticateAction(prevState, formData) {
  const data = Object.fromEntries(formData);
  const loginSchema = z
    .object({
      email: z
        .string()
        .trim()
        .min(1, "Email is required")
        .email("Invalid email address"),
      password: z
        .string()
        // .regex(PASSWORD_REGEX, "Provide a stronger password")
        .min(1, "Password is required")
        .min(8, "Password must be at least 8 characters"),
    })
    .safeParse({ email: data.email, password: data.password });

  if (!loginSchema.success) {
    const errors = {};
    loginSchema.error.issues.forEach((issue) => {
      errors[issue.path[0]] = issue.message;
    });
    return { success: false, error: errors };
  }

  let isSignedIn = false;
  let redirectPath = "/dashboard";

  try {
    // Call signIn with email and password directly (Supabase format)
    const result = await signIn(loginSchema.data.email, loginSchema.data.password);

    if (result.error) {
      return {
        success: false,
        message: mensajeDeErrorDeAcceso(result.error),
      };
    }

    isSignedIn = true;

    // Determine redirect path - always go to dashboard unless there's a specific callback
    const referer = headers().get("referer");
    if (referer) {
      const url = new URL(referer);
      const callbackPath = url.searchParams.get("callbackPath");
      // Only use callbackPath if explicitly provided and not a login/signup page
      if (callbackPath && !callbackPath.startsWith("/user/login") && !callbackPath.startsWith("/user/signup")) {
        redirectPath = callbackPath;
      }
    }

  } catch (error) {
    console.log("Login error:", error);
    isSignedIn = false;
    // Handle auth errors
    if (error?.message?.includes("Invalid") || error?.message?.includes("Credentials")) {
      return {
        success: false,
        message: "Email or password is incorrect",
      };
    }
    // Mismo criterio que arriba: el detalle del fallo no sale al navegador.
    return { success: false, message: mensajeDeErrorDeAcceso(error) };
  }

  // Redirect after successful login (outside try-catch because redirect throws)
  if (isSignedIn) {
    redirect(redirectPath);
  }

  return { success: false, message: "Something went wrong" };
}

export async function authenticateWithGoogle() {
  const { signInWithOAuth } = await import("../auth");
  const { url, error } = await signInWithOAuth("google", `${process.env.NEXT_PUBLIC_BASE_URL}/dashboard`);
  if (error || !url) {
    return { success: false, message: mensajeDeErrorDeAcceso(error) };
  }
  redirect(url);
}

export async function authenticateWithFacebook() {
  const { signInWithOAuth } = await import("../auth");
  const { url, error } = await signInWithOAuth("facebook", `${process.env.NEXT_PUBLIC_BASE_URL}/dashboard`);
  if (error || !url) {
    return { success: false, message: mensajeDeErrorDeAcceso(error) };
  }
  redirect(url);
}
