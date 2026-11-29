// College cards and the shortlist toggle.
import { useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { collegeMonogram, money, percent, place } from "../lib/format.js";
import { toast } from "../lib/store.js";
import { Icon } from "./icons.jsx";
import { Glass, IconButton, Tag } from "./kit.jsx";

export function controlLabel(ownership) {
  return ownership === 1 ? "Public" : ownership === 2 ? "Private nonprofit" : "College";
}

export function sizeLabel(size) {
  if (!Number.isFinite(size)) return null;
  return size < 5000 ? "Small" : size < 15000 ? "Medium" : "Large";
}

export function ShortlistButton({ college, onChange }) {
  const [on, setOn] = useState(!!college.shortlist);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (on) {
        await api.del(`/api/shortlist/${college.id}`);
        setOn(false);
        onChange?.(null);
        toast("Removed from your shortlist.");
      } else {
        const c = await api.put(`/api/shortlist/${college.id}`, {});
        setOn(true);
        onChange?.(c.shortlist);
        toast("Added to your shortlist.", "ok");
      }
    } catch (e) {
      toast(e.message, "bad");
    } finally {
      setBusy(false);
    }
  };
  return (
    <IconButton icon={on ? "bookmark-check" : "bookmark"} label={on ? `Remove ${college.name} from shortlist` : `Shortlist ${college.name}`} pressed={on} onClick={toggle} disabled={busy} />
  );
}

export function CollegeCard({ college, reason, compare }) {
  const why = reason || college.match?.reasons?.[0];
  return (
    <Glass as="article" class="college-card" interactive pad={false}>
      <div class="card-top">
        <span class="monogram" aria-hidden="true">
          {collegeMonogram(college.name)}
        </span>
        <div class="row" style={{ gap: "8px" }}>
          {compare}
          <ShortlistButton college={college} />
        </div>
      </div>
      <div class="stack stack--sm">
        <p class="college-card__place">
          <Icon name="map-pin" size={14} style={{ display: "inline", verticalAlign: "-2px", marginRight: "4px" }} />
          {place(college.city, college.state)}
        </p>
        <h3>
          <a class="stretched" href={`/app/colleges/${college.id}`}>
            {college.name}
          </a>
        </h3>
      </div>
      {why && <p class="opp-card__why">{why}</p>}
      <ul class="meta">
        <li>
          <Tag>{controlLabel(college.ownership)}</Tag>
        </li>
        {sizeLabel(college.size) && (
          <li>
            <Tag>{sizeLabel(college.size)}</Tag>
          </li>
        )}
        {college.topPrograms?.[0] && (
          <li>
            <Tag tone="blue">{college.topPrograms[0].label}</Tag>
          </li>
        )}
      </ul>
      <div class="stats-line">
        <div>
          <strong>{percent(college.admissionRate)}</strong>
          <span>admitted</span>
        </div>
        <div>
          <strong>{money(college.netPrice)}</strong>
          <span>avg net price</span>
        </div>
        <div>
          <strong>{percent(college.completionRate)}</strong>
          <span>graduate</span>
        </div>
      </div>
    </Glass>
  );
}
