"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, MailCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useForm, type FieldValues, type Path, type UseFormSetError } from "react-hook-form";
import { z } from "zod";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { SIGN_OUT_NOTICES, type SignOutReason } from "@/lib/auth/sign-out-notices";
import { api, ApiError, errorMessage } from "@/lib/api-client";
import {
  forgotPasswordSchema,
  loginSchema,
  passwordSchema,
  registerSchema,
  type LoginInput,
  type RegisterInput,
} from "@/lib/validators/auth";
import { meQueryKey } from "@/hooks/use-me";
import type { MeDTO } from "@/types/chat";

function applyServerErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>): string | null {
  if (error instanceof ApiError && error.fieldErrors) {
    for (const [field, messages] of Object.entries(error.fieldErrors)) {
      if (messages[0]) setError(field as Path<T>, { message: messages[0] });
    }
  }
  return errorMessage(error);
}

function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/chat";
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-8 space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );
}

function FormAlert({ message, tone = "error" }: { message: string | null; tone?: "error" | "success" }) {
  if (!message) return null;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          : "rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success"
      }
    >
      {message}
    </div>
  );
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const reason = params.get("reason");
  const notice = reason && reason in SIGN_OUT_NOTICES ? SIGN_OUT_NOTICES[reason as SignOutReason] : null;
  const form = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { identifier: "", password: "" } });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { user } = await api.post<{ user: MeDTO }>("/api/auth/login", values);
      queryClient.setQueryData(meQueryKey, user);
      router.replace(safeNext(params.get("next")));
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError));
    }
  });

  return (
    <>
      <Header title="Welcome back" subtitle="Sign in to pick up your conversations." />
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {formError ? <FormAlert message={formError} /> : <FormAlert message={notice} tone="success" />}
        <FormField
          label="E-mail or username"
          autoComplete="username"
          autoFocus
          error={form.formState.errors.identifier?.message}
          {...form.register("identifier")}
        />
        <FormField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={form.formState.errors.password?.message}
          {...form.register("password")}
        />
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-sm text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" className="h-10 w-full" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        New to ConnectSphere?{" "}
        <Link href="/register" className="font-medium text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", username: "", email: "", password: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await api.post<{ user: MeDTO; requiresVerification: boolean }>("/api/auth/register", values);
      if (res.requiresVerification) {
        setVerifyNotice(`We sent a verification link to ${res.user.email}. Open it to finish creating your account.`);
        return;
      }
      queryClient.setQueryData(meQueryKey, res.user);
      router.replace("/chat");
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError));
    }
  });

  if (verifyNotice) {
    return (
      <div className="space-y-4 text-center">
        <MailCheck className="mx-auto size-12 text-primary" />
        <h1 className="text-2xl font-semibold">Check your inbox</h1>
        <p className="text-sm text-muted-foreground">{verifyNotice}</p>
        <Button asChild variant="outline">
          <Link href="/login">Back to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <Header title="Create your account" subtitle="It takes less than a minute." />
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormAlert message={formError} />
        <FormField label="Full name" autoComplete="name" autoFocus error={form.formState.errors.name?.message} {...form.register("name")} />
        <FormField
          label="Username"
          autoComplete="username"
          hint="Letters, numbers, dots and underscores. People can find you by it."
          error={form.formState.errors.username?.message}
          {...form.register("username")}
        />
        <FormField label="E-mail" type="email" autoComplete="email" error={form.formState.errors.email?.message} {...form.register("email")} />
        <FormField
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters, with a letter and a number."
          error={form.formState.errors.password?.message}
          {...form.register("password")}
        />
        <Button type="submit" size="lg" className="h-10 w-full" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
          Create account
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<{ email: string }>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: "" } });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api.post("/api/auth/forgot-password", values);
      setSent(true);
    } catch (error) {
      setFormError(errorMessage(error));
    }
  });

  if (sent) {
    return (
      <div className="space-y-4 text-center">
        <MailCheck className="mx-auto size-12 text-primary" />
        <h1 className="text-2xl font-semibold">Check your e-mail</h1>
        <p className="text-sm text-muted-foreground">
          If an account exists for {form.getValues("email")}, we sent a link to reset the password. It expires in one hour.
        </p>
        <Button asChild variant="outline">
          <Link href="/login">Back to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <Header title="Reset your password" subtitle="Enter your e-mail and we'll send you a reset link." />
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormAlert message={formError} />
        <FormField label="E-mail" type="email" autoComplete="email" autoFocus error={form.formState.errors.email?.message} {...form.register("email")} />
        <Button type="submit" size="lg" className="h-10 w-full" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
          Send reset link
        </Button>
      </form>
      <p className="mt-6 text-center text-sm">
        <Link href="/login" className="text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}

const resetFormSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match" });

export function ResetPasswordForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<{ password: string; confirm: string }>({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { password: "", confirm: "" },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api.post("/api/auth/reset-password", { token, password: values.password });
      setDone(true);
    } catch (error) {
      setFormError(applyServerErrors(error, form.setError));
    }
  });

  if (done) {
    return (
      <div className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto size-12 text-success" />
        <h1 className="text-2xl font-semibold">Password updated</h1>
        <p className="text-sm text-muted-foreground">For your security, every device was signed out. Sign in with your new password.</p>
        <Button asChild>
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  if (!token) {
    return <FormAlert message="This reset link is incomplete. Request a new one from the sign-in page." />;
  }

  return (
    <>
      <Header title="Choose a new password" subtitle="You'll be signed out on all devices." />
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormAlert message={formError} />
        <FormField
          label="New password"
          type="password"
          autoComplete="new-password"
          autoFocus
          error={form.formState.errors.password?.message}
          {...form.register("password")}
        />
        <FormField
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          error={form.formState.errors.confirm?.message}
          {...form.register("confirm")}
        />
        <Button type="submit" size="lg" className="h-10 w-full" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
          Update password
        </Button>
      </form>
    </>
  );
}

export function VerifyEmail() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const queryClient = useQueryClient();
  const [state, setState] = useState<"verifying" | "done" | "error">(token ? "verifying" : "error");
  const [message, setMessage] = useState(token ? "" : "This verification link is incomplete.");
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api
      .post("/api/auth/verify-email", { token })
      .then(() => {
        setState("done");
        void queryClient.invalidateQueries({ queryKey: meQueryKey });
      })
      .catch((error: unknown) => {
        setState("error");
        setMessage(errorMessage(error));
      });
  }, [token, queryClient]);

  return (
    <div className="space-y-4 text-center">
      {state === "verifying" && <Loader2 className="mx-auto size-10 animate-spin text-primary" />}
      {state === "done" && <CheckCircle2 className="mx-auto size-12 text-success" />}
      {state === "error" && <XCircle className="mx-auto size-12 text-destructive" />}
      <h1 className="text-2xl font-semibold">
        {state === "verifying" ? "Verifying your e-mail…" : state === "done" ? "E-mail verified" : "We couldn't verify your e-mail"}
      </h1>
      {state === "error" && <p className="text-sm text-muted-foreground">{message} You can request a new link from your settings.</p>}
      {state !== "verifying" && (
        <Button asChild>
          <Link href="/chat">Continue to ConnectSphere</Link>
        </Button>
      )}
    </div>
  );
}

