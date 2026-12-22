create table menu_items (
  item text primary key,
  category text not null,
  price integer not null check (price >= 0)
);

create table orders (
  bill_no integer primary key,
  outlet text not null,
  ordered_at timestamp not null,
  order_type text not null,
  payment text not null
);

create table order_items (
  bill_no integer not null references orders (bill_no),
  item text not null references menu_items (item),
  quantity integer not null check (quantity > 0),
  primary key (bill_no, item)
);
