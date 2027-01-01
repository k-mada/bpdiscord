import Card from "./Card";
import { useDiaryPace } from "../hooks/useDiaryPace";
import { formatMonthDay } from "../utilities";

const DiaryPaceCard = ({ username }: { username: string }) => {
  const pace = useDiaryPace(username);
  if (!pace) return null;

  return (
    <Card className="text-center">
      <h4 className="type-h2 text-letterboxd-text-primary mb-4">
        {pace.year} pace
      </h4>
      <p className="text-letterboxd-text-muted type-body">On pace for</p>
      <p className="type-h1 text-letterboxd-text-primary tabular-nums">
        {pace.projected.toLocaleString()}
      </p>
      <p className="text-letterboxd-text-muted type-body">films this year</p>
      <p className="mt-4 text-letterboxd-text-secondary type-body-sm">
        {pace.logged.toLocaleString()} logged through{" "}
        {formatMonthDay(pace.asOf)}, rewatches included
      </p>
    </Card>
  );
};

export default DiaryPaceCard;
