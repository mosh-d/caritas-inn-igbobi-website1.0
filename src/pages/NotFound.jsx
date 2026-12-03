import SEO from "../components/seo/SEO";
import ErrorScreen from "../components/shared/ErrorScreen";

export default function NotFound() {
  return (
    <>
      <SEO
        title="Page Not Found | Caritas Inn Igbobi"
        description="The page you're looking for doesn't exist or has been moved."
        type="website"
        noindex={true}
      />
      <ErrorScreen kind="notFound" />
    </>
  );
}
