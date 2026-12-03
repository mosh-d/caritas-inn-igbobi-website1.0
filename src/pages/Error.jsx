import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import MainNavBar from "../components/shared/MainNavBar";
import ErrorScreen from "../components/shared/ErrorScreen";

// Shown when a page can't be drawn. It says which kind of problem it was in
// plain words (components/shared/ErrorScreen) instead of one message for all.
function kindOf(error) {
  if (isRouteErrorResponse(error) && error.status === 404) return "notFound";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  // An open tab still on the old version after a deploy asks for a file that
  // is gone.
  const text = String(error?.message || error || "");
  if (/dynamically imported module|Importing a module script failed|Loading chunk|MIME type/i.test(text)) {
    return "updated";
  }
  return "broken";
}

export default function ErrorPage() {
  const error = useRouteError();
  return (
    <>
      <MainNavBar />
      <ErrorScreen kind={kindOf(error)} />
    </>
  );
}
