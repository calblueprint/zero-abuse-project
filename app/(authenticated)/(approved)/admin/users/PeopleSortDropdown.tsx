"use client";

import type { PeopleSort, PeopleView } from "./view";
import SelectMenu from "@/components/SelectMenu";
import { DATE_LABELS, PEOPLE_SORTS, peopleQuery, SORT_LABELS } from "./view";

type Props = {
  view: PeopleView;
  navigate: (href: string) => void;
};

export default function PeopleSortDropdown({ view, navigate }: Props) {
  const options = PEOPLE_SORTS.map(value => ({
    value,
    label:
      view.tab === "invited" && value === "joined"
        ? DATE_LABELS.invited
        : SORT_LABELS[value],
  }));

  return (
    <SelectMenu
      options={options}
      value={view.sort}
      variant="atlas-pill"
      pillLabel="Sort"
      onChange={sort =>
        navigate(
          `/admin/users${peopleQuery(view, { sort: sort as PeopleSort })}`,
        )
      }
    />
  );
}
