-- Seed products currently shown in public/index.html

INSERT OR IGNORE INTO products (name, description, image_file, price_inr)
VALUES
    ('Aqua Blue', 'Fresh aquatic fragrance profile', 'p1.jpg', 799),
    ('Sandal Classic', 'Warm sandalwood-inspired scent', 'p2.jpg', 599),
    ('Coco Chanel', 'Elegant premium fragrance profile', 'p3.jpg', 1299),
    ('Royal Blue', 'Bold and long-lasting scent', 'p4.jpg', 1299);
