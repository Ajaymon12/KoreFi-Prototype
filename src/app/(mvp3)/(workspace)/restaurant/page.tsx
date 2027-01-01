import { Suspense } from "react";
import { MyRestaurant } from "@/components/moncafe/MyRestaurant";

export default function Page() {
  return (
    <Suspense>
      <MyRestaurant />
    </Suspense>
  );
}
