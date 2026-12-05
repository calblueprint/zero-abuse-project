"use client";

import type { PeopleSort, PeopleView } from "./view";
import { useRouter } from "next/navigation";
import SelectMenu from "@/components/SelectMenu";
import { PEOPLE_SORTS, peopleQuery, SORT_LABELS } from "./view";

const options = PEOPLE_SORTS.map(value => ({
  value,
  label: SORT_LABELS[value],
}));

export default function PeopleSortDropdown({ view }: { view: PeopleView }) {
  const router = useRouter();

  return (
    <SelectMenu
      options={options}
      value={view.sort}
      variant="atlas-pill"
      pillLabel="Sort"
      onChange={sort =>
        router.push(
          `/admin/users${peopleQuery(view, { sort: sort as PeopleSort })}`,
        )
      }
    />
  );
}
