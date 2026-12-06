"use client";

import type { PeopleSort, PeopleView } from "./view";
import SelectMenu from "@/components/SelectMenu";
import { PEOPLE_SORTS, peopleQuery, SORT_LABELS } from "./view";

const options = PEOPLE_SORTS.map(value => ({
  value,
  label: SORT_LABELS[value],
}));

type Props = {
  view: PeopleView;
  navigate: (href: string) => void;
};

export default function PeopleSortDropdown({ view, navigate }: Props) {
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
