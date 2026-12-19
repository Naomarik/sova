import { Icon } from "./ui";

/** A card whose code file this page's build can't load: only the newer page draws it. */
export function NewerSovaBox() {
  return (
    <div class="banner banner-error card-error" role="status">
      <Icon name="alert-circle" class="banner-icon" />
      <div class="banner-main">
        <p class="banner-title">This card needs the newer Sova. Reload the page to draw it.</p>
      </div>
      <div class="banner-action">
        <button type="button" class="button button-sm" onClick={() => location.reload()}>
          Reload Page
        </button>
      </div>
    </div>
  );
}
