import { Alert, Anchor, Button, List, PasswordInput, Progress, Stack, Text, TextInput } from "@mantine/core";
import { hasLength, isEmail, isNotEmpty, useForm } from "@mantine/form";
import { IconAlertCircle, IconCloudOff } from "@tabler/icons-react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { api, ApiError, type DatabaseInput, type MailInput, type UpdatePolicy } from "../api/client";
import { thisDeviceName } from "../auth/device";
import { setSession } from "../auth/session";
import { AuthCard } from "../components/AuthCard";
import { formError } from "../components/formErrors";
import { RestoreServerForm } from "../components/RestoreServerForm";
import { useServerAddress } from "../components/useServerAddress";
import { desktop } from "../desktop";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import { CheckStep } from "./install/CheckStep";
import { CodeStep } from "./install/CodeStep";
import { CronStep } from "./install/CronStep";
import { DatabaseStep } from "./install/DatabaseStep";
import { MailStep } from "./install/MailStep";
import { makeCronToken } from "./install/values";

export const MIN_PASSWORD_LENGTH = 10;

const route = getRouteApi("/setup");

type Step = "welcome" | "code" | "check" | "database" | "mail" | "cron" | "admin";

/** The installer's steps without config.php; with it (written by hand, say), only the code and the admin. */
const INSTALL: Step[] = ["welcome", "code", "check", "database", "mail", "cron", "admin"];
const CONFIGURED: Step[] = ["code", "admin"];

/**
 * "/setup": the installer, step by step, while the server has no config.php (Install\*): the install code from
 * var/install-code-…, what the webspace offers, the database, emails, the cron and updates; the server then writes
 * config.php. And, once it's configured, the first account, the admin, or, moving a server, its backup restored
 * instead. The desktop app makes the admin, but leaves the rest to a browser.
 */
export function Setup() {
  const status = route.useLoaderData();
  const address = useServerAddress();
  const navigate = useNavigate();
  const [steps] = useState<Step[]>(status?.configured ? CONFIGURED : INSTALL);
  const [step, setStep] = useState<Step>(steps[0] ?? "admin");
  const [code, setCode] = useState("");
  const [database, setDatabase] = useState<DatabaseInput>({
    host: "localhost",
    port: 3306,
    name: "",
    user: "",
    password: "",
  });
  const [mail, setMail] = useState<MailInput | null>(null);
  const [policy, setPolicy] = useState<UpdatePolicy>("automatic");
  const [cronToken] = useState(makeCronToken);

  if (!status) {
    return (
      <AuthCard title={t("setup.title")}>
        <Alert color="red" icon={<IconCloudOff />}>
          {t("server.unreachable")}
        </Alert>
      </AuthCard>
    );
  }

  if (!status.configured && desktop) {
    return (
      <AuthCard title={t("install.title")}>
        <Text size="sm">{t("install.desktop", { url: address ?? "" })}</Text>
      </AuthCard>
    );
  }

  const index = steps.indexOf(step);
  const next = () => setStep(steps[index + 1] ?? "admin");
  const done = () => void navigate({ to: "/" });

  return (
    <AuthCard title={step === "admin" ? t("setup.title") : t("install.title")} wide={steps === INSTALL}>
      <Stack gap={4}>
        <Text size="xs" c="dimmed" data-install-step={step}>
          {index + 1} / {steps.length} · {t(`install.step.${step}` as TextId)}
        </Text>
        <Progress value={(100 * (index + 1)) / steps.length} size="sm" />
      </Stack>
      {step === "welcome" && (
        <Stack gap="sm">
          <Text size="sm">{t("install.welcome.text")}</Text>
          <List size="sm" spacing={4}>
            <List.Item>{t("install.welcome.ftp")}</List.Item>
            <List.Item>{t("install.welcome.database")}</List.Item>
            <List.Item>{t("install.welcome.mail")}</List.Item>
            <List.Item>{t("install.welcome.cron")}</List.Item>
          </List>
          <Button mt="xs" onClick={next}>
            {t("install.start")}
          </Button>
        </Stack>
      )}
      {step === "code" && (
        <CodeStep
          code={code}
          onDone={(value) => {
            setCode(value);
            next();
          }}
          onSetUp={done}
        />
      )}
      {step === "check" && <CheckStep code={code} onDone={next} />}
      {step === "database" && (
        <DatabaseStep
          code={code}
          database={database}
          onDone={(value) => {
            setDatabase(value);
            next();
          }}
        />
      )}
      {step === "mail" && (
        <MailStep
          code={code}
          mail={mail}
          onDone={(value) => {
            setMail(value);
            next();
          }}
        />
      )}
      {step === "cron" && (
        <CronStep
          code={code}
          database={database}
          mail={mail}
          cronToken={cronToken}
          policy={policy}
          onPolicy={setPolicy}
          onDone={() => setStep("admin")}
        />
      )}
      {step === "admin" && <AdminStep code={code} onDone={done} />}
      {/* Once config.php is written, there's no going back to the steps before. */}
      {index > 0 && step !== "admin" && (
        <Anchor component="button" type="button" size="sm" onClick={() => setStep(steps[index - 1] ?? "welcome")}>
          {t("install.back")}
        </Anchor>
      )}
    </AuthCard>
  );
}

/** The first account, the admin, with the install code given before; or a server's backup restored instead. */
function AdminStep({ code, onDone }: { code: string; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const form = useForm({
    mode: "uncontrolled",
    initialValues: { name: "", email: "", password: "" },
    validate: {
      name: isNotEmpty(t("form.nameMissing")),
      email: isEmail(t("form.emailInvalid")),
      password: hasLength({ min: MIN_PASSWORD_LENGTH }, t("form.passwordShort", { min: MIN_PASSWORD_LENGTH })),
    },
  });

  if (restoring) return <RestoreServerForm code={code} onCancel={() => setRestoring(false)} />;

  const submit = form.onSubmit(async (values) => {
    setError(null);
    try {
      setSession(await api.setup({ ...values, code, deviceName: thisDeviceName() }));
      onDone();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "setup-done") onDone();
      else {
        const problem = formError(caught);
        if ("field" in problem) form.setFieldError(problem.field, problem.message);
        else setError(problem.message);
      }
    }
  });

  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {t("setup.text")}
        </Text>
        <TextInput label={t("form.name")} autoComplete="name" key={form.key("name")} {...form.getInputProps("name")} />
        <TextInput
          label={t("form.email")}
          type="email"
          autoComplete="email"
          key={form.key("email")}
          {...form.getInputProps("email")}
        />
        <PasswordInput
          label={t("form.password")}
          description={t("form.passwordHint", { min: MIN_PASSWORD_LENGTH })}
          autoComplete="new-password"
          key={form.key("password")}
          {...form.getInputProps("password")}
        />
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Button type="submit" loading={form.submitting} mt="xs">
          {t("setup.submit")}
        </Button>
        <Anchor component="button" type="button" size="sm" onClick={() => setRestoring(true)}>
          {t("restore.link")}
        </Anchor>
      </Stack>
    </form>
  );
}
