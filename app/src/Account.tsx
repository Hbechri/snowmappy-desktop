import { Check, ChevronRight, ExternalLink, LoaderCircle, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import about from "../legal/about.json";
import googleDark from "./brand/google-dark.svg";
import googleLight from "./brand/google-light.svg";
import { backend, type Account as State } from "./api";
import { GUIDE, LegalLink } from "./Legal";
import { Info, Message, StateChip } from "./ui";

/** Google has not reviewed SnowMapPy's sign-in yet: it works for invited accounts only, and for 7 days at a time. */
const TESTING = about.google_review === "testing";

/** Whether a sign-in waits for the person in their browser, and why the last thing asked here failed, with the step where it was asked. */
export type Signing = { waiting: boolean; problem: string; step?: 1 | 3 };
/** Into the visible part of the page; one function for every render, so that it runs once. */
const inSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

/** Earth Engine sign-in: the person's own Google account, in their browser, and the Cloud project requests go to. The app holds the state: a sign-in goes on while another page is shown. */
export function Account({ account, onChange, signing: { waiting, problem, step }, onSigning, onNew }: { account: State | null; onChange: (account: State) => void; signing: Signing; onSigning: (signing: Signing) => void; onNew?: () => void }) {
  const [project, setProject] = useState("");
  const [checking, setChecking] = useState(false); // Earth Engine is being asked about the project
  useEffect(() => setProject(account?.project ?? account?.client_project ?? ""), [account?.project, account?.client_project]);
  useEffect(() => {
    backend.account().then(onChange, (e) => onSigning({ waiting, problem: String(e) }));
  }, []);

  const act = async (task: () => Promise<State>, step: 1 | 3, waiting = false) => {
    onSigning({ waiting, problem: "" });
    try {
      onChange(await task());
      onSigning({ waiting: false, problem: "" });
    } catch (e) {
      onSigning({ waiting: false, problem: String(e), step });
      backend.account().then(onChange, () => {}); // Google may have ended the sign-in
    }
  };
  // why the last thing asked failed, under the button that asked it
  const refusal = (at?: 1 | 3) =>
    problem && step === at && (
      <p className="problem" role="alert" ref={inSight}>
        <Message>{problem}</Message>
      </p>
    );

  const ready = account?.signed_in && account.project;
  const out = account?.signed_in === false;
  const steps = [account?.signed_in, !!account?.project, !!account?.project];
  return (
    <article className="page narrow">
      <header className="page-head">
        <div>
          <h1>Earth Engine account</h1>
          <div className="standing" role="status">
            <StateChip state={ready ? "done" : account ? "interrupted" : "queued"}>{!account ? "Checking" : ready ? "Ready" : account.signed_in ? "Project missing" : "Not signed in"}</StateChip>
            {account && <span>{ready ? `Signed in as ${account.email ?? "your Google account"}, project ${account.project}.` : "Runs download MODIS from Earth Engine with your own Google account and Cloud project."}</span>}
          </div>
        </div>
        {ready && onNew && (
          <div className="actions">
            <button type="button" className="btn primary" onClick={onNew}>
              <Plus aria-hidden="true" />
              New run
            </button>
          </div>
        )}
      </header>
      {refusal()}

      {account && !account.configured && (
        <p className="problem" role="alert">
          This copy of the app was built without a Google sign-in client, so it cannot sign in. Builds made for distribution have one.
        </p>
      )}

      <section className="card">
        <h2>Set up</h2>
        {account && !ready && (
          <p className="note">
            About fifteen minutes, most of them on Google's pages. The{" "}
            <button type="button" className="link" onClick={() => backend.openLink(GUIDE)}>
              guide
            </button>{" "}
            goes through each step.
          </p>
        )}
        <ol className="setup-steps">
          <li data-done={steps[0] || undefined}>
            <Mark done={steps[0]} n={1} />
            <div>
              <h3>Sign in with your Google account</h3>
              <p className="note">On Google's page, in your browser: SnowMapPy never sees your password, and asks for your email address and for read-only access to Earth Engine.</p>
              {out && account.email && !waiting && (
                <p className="note">
                  The sign-in of {account.email} has ended. Sign in again, or{" "}
                  <button type="button" className="link" onClick={() => act(backend.signOut, 1)}>
                    remove it from this computer
                  </button>
                  .
                </p>
              )}
              {out && account.own_client ? (
                <p className="note">With your own sign-in file: use the Google account it was made with. A file stops working when it has not been used for six months, because Google deletes its entry: then make a new one.</p>
              ) : (
                out && TESTING && (
                  <p className="note">
                    {waiting
                      ? "If Google says that access is blocked, this account is not invited: cancel here, then use a sign-in file of your own."
                      : "Google has not reviewed SnowMapPy yet. With an invited account, choose Continue when Google says so, and sign in again every 7 days. With any other account, use a sign-in file of your own."}
                  </p>
                )
              )}
              <div className="folder">
                {account?.signed_in ? (
                  <>
                    <output className="path">{account.email ?? "Signed in"}</output>
                    <button type="button" className="btn" onClick={() => act(backend.signOut, 1)}>
                      Sign out
                    </button>
                  </>
                ) : waiting ? (
                  <>
                    <output className="path">Waiting for the sign-in in your browser</output>
                    <button type="button" className="btn" onClick={() => backend.cancelSignIn()}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <GoogleButton disabled={!account?.configured} onClick={() => act(backend.signIn, 1, true)} />
                )}
              </div>
              {refusal(1)}
              {account?.signed_in && <p className="note">Signing out also ends SnowMapPy's sign-in on your other computers.</p>}
              {!waiting && (account?.own_client || (out && TESTING)) && <OwnClient used={account.own_client} choose={(own) => act(() => backend.useClient(own), 1)} />}
            </div>
          </li>
          <li data-done={steps[1] || undefined}>
            <Mark done={steps[1]} n={2} />
            <div>
              <h3 aria-label="Register a Cloud project for Earth Engine">
                Register a Cloud project for Earth Engine
                <Info about="the Cloud project">
                  <p>
                    <b>Cloud project</b>: the place in your Google account where Earth Engine counts your use. Any name will do for a new one.
                  </p>
                </Info>
              </h3>
              <p className="note">If you have no project, the page lets you create one. Free for research, teaching and other non-commercial use. Google asks for 2-Step Verification on your account. Skip this step if your project is registered already.</p>
              <p>
                <button type="button" className="btn" onClick={() => backend.openLink("https://console.cloud.google.com/earth-engine/configuration")}>
                  Open the registration page
                  <ExternalLink aria-hidden="true" />
                </button>
              </p>
            </div>
          </li>
          <li data-done={steps[2] || undefined}>
            <Mark done={steps[2]} n={3} />
            <div>
              <h3>Enter the project's id</h3>
              <p className="note">Like my-snow-project: the id, not the name, as Google shows both. It stays on this computer and is never written into results, logs or run folders.</p>
              <form className="folder"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (checking) return;
                  setChecking(true);
                  act(() => backend.setProject(project), 3).finally(() => setChecking(false));
                }}
              >
                <input type="text" value={project} onChange={(e) => setProject(e.target.value)} spellCheck={false} autoComplete="off" aria-label="Cloud project id" placeholder="Project id" disabled={!account?.signed_in} readOnly={checking} />
                <button type="submit" className="btn primary" disabled={!account?.signed_in || !project.trim() || project.trim() === account?.project} aria-disabled={checking || undefined}>
                  {checking && <LoaderCircle className="spin" aria-hidden="true" />}
                  {checking ? "Checking with Earth Engine" : "Save project"}
                </button>
              </form>
              {refusal(3)}
            </div>
          </li>
        </ol>
      </section>

      <p className="fine">
        How SnowMapPy handles your account: the <LegalLink doc="privacy">privacy policy</LegalLink> and the <LegalLink doc="terms">terms of use</LegalLink>. You can take back its access at any time in your{" "}
        <button type="button" className="link" onClick={() => backend.openLink("https://myaccount.google.com/permissions")}>
          Google Account
        </button>
        .
      </p>
    </article>
  );
}

/** A step's number, or a tick once it is done. */
function Mark({ done, n }: { done?: boolean; n: number }) {
  return (
    <span className="step-mark">
      {done ? <Check aria-hidden="true" /> : n}
      {done && <span className="sr">Done</span>}
    </span>
  );
}

/** Google's own sign-in button: the image it gives for each theme. */
function GoogleButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="gsi" disabled={disabled} onClick={onClick}>
      <img src={googleLight} width="180" height="40" alt="Sign in with Google" />
      <img src={googleDark} width="180" height="40" alt="Sign in with Google" />
    </button>
  );
}

/** A sign-in file of the person's own (Google's "Personal mode"), which needs no review by Google: how to make it, or that one is in use. */
function OwnClient({ used, choose }: { used: boolean; choose: (own: boolean) => void }) {
  if (used)
    return (
      <p className="note">
        SnowMapPy signs in with your own file.{" "}
        <button type="button" className="link" onClick={() => choose(false)}>
          Stop using it
        </button>
      </p>
    );
  return (
    <details className="own-client">
      <summary>
        <ChevronRight aria-hidden="true" />
        Use a sign-in file of your own
      </summary>
      <ol>
        <li>
          Make the file on Google's page, with the account you use for Earth Engine: let it create a new project, choose Desktop app, agree to the terms and continue, then choose Download JSON. It is free, and needs no invitation and no weekly sign-in.
          <br />
          <button type="button" className="btn" onClick={() => backend.openLink("https://console.cloud.google.com/auth/overview/personal")}>
            Open Google's page
            <ExternalLink aria-hidden="true" />
          </button>
        </li>
        <li>
          Give the file to SnowMapPy. It is kept in Windows Credential Manager, for your account only.
          <br />
          <button type="button" className="btn" onClick={() => choose(true)}>
            Choose the file
          </button>
        </li>
      </ol>
    </details>
  );
}
